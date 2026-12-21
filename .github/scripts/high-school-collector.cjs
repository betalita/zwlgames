'use strict';
const fs=require('node:fs/promises');const path=require('node:path');
const {SCHOOLS,TRACKED_SCHOOLS,SEASON,LEAGUE,HIGH_SCHOOL_PLAYERS,isInactiveHighSchoolPlayer}=require('./high-school-lib/high-school-roster');
const {SEEDS}=require('./high-school-lib/high-school-schedule-seeds');
const {parseSchoolSchedule}=require('./high-school-lib/high-school-sources');
const {validateSnapshot,SEED_VERIFIED_AT}=require('./high-school-lib/high-school-snapshot');
const {fetchOfficialSource}=require('./high-school-lib/official-source-fetch');
const {MAXPREPS,WASATCH_MAXPREPS,LEGIT_TEAMS,parseMaxPreps,parseLegitBox,mergeSchedules}=require('./high-school-lib/high-school-external');
const {collectBellaVista}=require('./high-school-lib/high-school-bella-vista');
const {collectNotreDame}=require('./high-school-lib/high-school-neprep');
const {normalizeRecord}=require('./high-school-lib/high-school-records');
const {recoverHighSchoolDeadline,highSchoolTiming}=require('./high-school-lib/high-school-postgame');
const {inspectMediaResult,isMediaUrl}=require('./high-school-lib/high-school-media-evidence');
const {DAILY_ARCHIVE,LISTING,HUPU_LISTINGS,parseMediaListing,parseMediaPage}=require('./high-school-media.cjs');
const {BALLFROG_URL,prepUrl,parseBallfrog,parsePrepFinals,applyFinals}=require('./high-school-lib/high-school-result-sources');
const {NIKE_FIXTURES,NIKE_BOX_PREFIX,parseNikeFixtures,collectNike}=require('./high-school-lib/high-school-nike');
const {collectIolani}=require('./high-school-lib/high-school-iolani');
const {fillPrepSchedule}=require('./high-school-lib/high-school-result-sources');
const {collectOrganizers,organizerFor,preferOrganizerScore}=require('./high-school-lib/high-school-tournaments');
const FILE='data/high-school-2026-27.json';
const day=value=>new Date(value).toISOString().slice(0,10);
const maxPrepsId = /^mp-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function maxPrepsGame(row) {
 const link = /^https:\/\/www\.maxpreps\.com\/[^?]+\/basketball\/game\/[^?]+\/\?c=([a-f0-9-]{36})(?:&|$)/i.exec(row.sourceUrl);
 const linkedId = link && `mp-${link[1].toLowerCase()}`;
 if (!maxPrepsId.test(row.id)) return linkedId;
 return !linkedId || linkedId === row.id.toLowerCase() ? row.id.toLowerCase() : null;
}
function sameMaxPrepsGame(a, b) {
 const sourceId = maxPrepsGame(a);
 const name = row => row.opponent.replace(/\s*\*+$/, '').trim().toLowerCase();
 return !!sourceId && sourceId === maxPrepsGame(b) &&
  a.schoolId === b.schoolId && a.date === b.date && name(a) === name(b);
}
const same=(a,b)=>a.id===b.id||sameMaxPrepsGame(a,b)||
 a.schoolId===b.schoolId&&a.date===b.date&&a.opponent.toLowerCase()===b.opponent.toLowerCase()&&
 (!maxPrepsGame(a)||!maxPrepsGame(b)||maxPrepsGame(a)===maxPrepsGame(b));
const checkKey=r=>`${r.schoolId}:${r.id}`;
function timing(record,previous){
 const g=normalizeRecord(record),old=previous?.postgameChecks?.[checkKey(record)];
 return {...g,...highSchoolTiming(g),starts_at:g.startsAt,players:g.players.filter(p=>!isInactiveHighSchoolPlayer(p.playerId)),
  ...(old?.startsAt===g.startsAt&&old.sourceDate===record.date?{last_checked_at:old.lastCheckedAt}:{} )};
}
// Old publications can still contain inactive schools. Exclude them before
// assigning any of the three postgame slots or spending a source request.
const trackedEntries=previous=>(previous?.schools||[]).filter(entry=>Object.hasOwn(TRACKED_SCHOOLS,entry.schoolId));
function dueSchools(previous,now=new Date()){
 const due=new Map();
 for(const entry of trackedEntries(previous))for(const record of entry.games||[]){
  try{const next=recoverHighSchoolDeadline(timing(record,previous),now);if(!next||next.getTime()>now.getTime())continue;
   if(!due.has(entry.schoolId))due.set(entry.schoolId,new Set());due.get(entry.schoolId).add(checkKey(record));
  }catch{/* Unverified identities/timing cannot create postgame work. */}
 }
 return due;
}
function publishSchool(previous,current,now,onConflict){
 if(!current){
  if(!previous||previous.mode!=='verified-seed'&&now.getTime()-Date.parse(previous.fetchedAt)>72*3600000)return null;
  return previous;
 }
 if(current.games.every(g=>g.bootstrap===true)&&previous?.games.some(g=>g.bootstrap!==true))
   return publishSchool(previous,null,now);
 const preserveFinal = (row, old) => {
  if(!old||old.state!=='post')return row;
  const retained = sameMaxPrepsGame(row, old) ? { ...old, id: row.id, opponent: row.opponent } : old;
  if(row.state==='pre')return retained;
  const officialUpgrade=isMediaUrl(old.sourceUrl)&&!isMediaUrl(row.sourceUrl)&&row.date===old.date&&row.schoolId===old.schoolId&&row.opponent===old.opponent;
  const conflict=message=>{
   if(!onConflict)throw new Error(message);
   onConflict(row,message);
   return old.id !== row.id && sameMaxPrepsGame(row, old) ? row : retained;
  };
  if(row.schoolScore!==old.schoolScore||row.opponentScore!==old.opponentScore){
   if(preferOrganizerScore(old,row))return row;
   if(!officialUpgrade)return conflict('confirmed final score conflict');
   return {...row,evidence:undefined};
  }
  if(officialUpgrade&&(!old.evidence||row.players?.length))return row;
  if(old.evidence&&!row.players?.length&&old.date===row.date&&old.opponent===row.opponent)
   return {...row,players:old.players,evidence:old.evidence};
  const players=new Map((old.players||[]).map(p=>[p.playerId,p]));
  for(const player of row.players||[]){
   const prior=players.get(player.playerId);
   if(prior&&(prior.stats&&player.dnp||prior.dnp&&player.stats))return conflict('DNP/ready statistics conflict');
   if(prior?.stats&&player.stats&&Object.entries(player.stats).some(([k,v])=>prior.stats[k]!=null&&String(prior.stats[k])!==String(v)))return conflict('confirmed player statistics conflict');
   players.set(player.playerId,prior?.stats&&player.stats?{...prior,...player,stats:{...prior.stats,...player.stats}}:player);
  }
  return {...row,sourceUrl:organizerFor(old)&&!row.players?.length?old.sourceUrl:row.sourceUrl,players:[...players.values()]};
 };
 const games = current.games
  .filter(row => !maxPrepsId.test(row.id) || !current.games.some(other =>
   !maxPrepsId.test(other.id) && sameMaxPrepsGame(other, row)))
  .map(row => {
   const previousGames = previous?.games || [];
   const prior = previousGames.find(old => old.id === row.id) || previousGames.find(old => same(old, row));
   const alternatives = [...previousGames, ...current.games.filter(other => other !== row)]
    .filter(old => old !== prior && old.id !== row.id && sameMaxPrepsGame(row, old));
   const best = preserveFinal(row, prior);
   return alternatives.reduce(preserveFinal, best);
  });
 for(const old of previous?.games||[])if(old.state==='post'&&!games.some(g=>same(g,old)))games.push(old);
 const mode=games.every(g=>g.bootstrap===true)?'verified-seed':'automatic';
 const result={...current,mode,fetchedAt:mode==='verified-seed'?SEED_VERIFIED_AT:now.toISOString(),games};
 validateSnapshot({schemaVersion:1,league:LEAGUE,season:SEASON,generatedAt:now.toISOString(),schools:[result]},now);
 return result;
}
async function defaultFetch(url){
 const contentTypes=url===BALLFROG_URL||url===NIKE_FIXTURES||url.startsWith(NIKE_BOX_PREFIX)?['application/json']:['text/html','application/pdf','text/calendar'];
 const result=await fetchOfficialSource(url,new URL(url).hostname,{timeoutMs:12000,maxBytes:3*1024*1024,contentTypes});
 return result.body.toString('utf8');
}
async function collect({now=new Date(),previous=null,fetchText=defaultFetch,postgameOnly=false,schoolIds}={}){
 if(schoolIds!==undefined&&(!postgameOnly||!Array.isArray(schoolIds)||!schoolIds.length||schoolIds.length>3||
  new Set(schoolIds).size!==schoolIds.length||schoolIds.some(id=>!Object.hasOwn(SCHOOLS,id))))throw Error('invalid high school dispatch scope');
 const due=dueSchools(previous,now);
 const lastCheck=schoolId=>Math.min(...[...(due.get(schoolId)||[])].map(key=>Date.parse(previous?.postgameChecks?.[key]?.lastCheckedAt)||0));
 const selected=new Set([...due.keys()].filter(id=>!schoolIds||schoolIds.includes(id)).sort((a,b)=>lastCheck(a)-lastCheck(b)).slice(0,3));
 if(postgameOnly&&!selected.size)return previous;
 // A full refresh also checks recent incomplete fixtures between postgame
 // checkpoints. Cheap postgame probes retain their no-work/no-request behavior.
 const mediaDue=postgameOnly?due:dueSchools(previous?{...previous,postgameChecks:{}}:null,now);
 const sources=[],schools=[],cache=new Map();
 let mediaReads=0;
 let nikeFixtures;
 const previousNikeRecords=trackedEntries(previous).flatMap(entry=>entry.games);

 const postgameChecks={...(previous?.postgameChecks||{})};
 const schoolChecks=Object.fromEntries(Object.entries(previous?.schoolChecks||{}).filter(([id,check])=>
  Object.hasOwn(TRACKED_SCHOOLS,id)&&now.getTime()-Date.parse(check.attemptedAt)<72*3600000));
 const accessed=new Set();let activeSchool=null;
 const read=url=>{if(activeSchool)accessed.add(activeSchool);if(!cache.has(url))cache.set(url,fetchText(url));return cache.get(url);};
 for(const [schoolId,school] of Object.entries(TRACKED_SCHOOLS)){
  activeSchool=schoolId;
  const old=previous?.schools?.find(s=>s.schoolId===schoolId);let records=null;
  if(postgameOnly&&!selected.has(schoolId)){const retained=publishSchool(old,null,now);if(retained)schools.push(retained);continue;}
  const report=(source,status,message,games)=>sources.push({schoolId,source,status,message,games});
  try{
   if(schoolId==='bella-vista'){
    const calendar=await collectBellaVista(read,report);
    const seeds=SEEDS.filter(r=>r.schoolId===schoolId||r.opponentSchoolId===schoolId).map(r=>({...r,bootstrap:true}));
    records=mergeSchedules(seeds,calendar);
   }
   else if(schoolId==='notre-dame-prep-ny')records=await collectNotreDame(read,report);
   else if(school.adapter){records=parseSchoolSchedule(schoolId,await read(school.url));report('official','ok',null,records.length);}
   else if(school.seed){
    records=SEEDS.filter(r=>r.schoolId===schoolId||r.opponentSchoolId===schoolId).map(r=>({...r,bootstrap:true}));
    if(!records.length)throw new Error('verified seeds missing');
    const page=await read(schoolId==='wasatch-national'?school.url:records[0].sourceUrl);
    if(schoolId==='wasatch-national'&&!page.includes('2026-27-Schedule.pdf'))throw new Error('reviewed schedule link is no longer present');
    report('verified-seed','ok','2026-11-11 transcription; source availability rechecked',records.length);
   }else report('official','pending','awaiting a verified schedule for this exact squad',0);
  }catch(error){report('official','error',error.message);records=null;}
  if(MAXPREPS[schoolId]){
   try{
    const extra=parseMaxPreps(schoolId,await read(MAXPREPS[schoolId].url),MAXPREPS[schoolId].url);
    if(extra.length){
     records=mergeSchedules(records||[],extra,{onConflict:message=>report('maxpreps-identity','warning',message)});
     report('maxpreps','ok',null,extra.length);
    }
    else report('maxpreps','pending','no individually dated current matchups',0);
   }catch(error){report('maxpreps','error',error.message);}
  }
  if(!postgameOnly)records=await fillPrepSchedule(schoolId,records,old?.games,read,report);
  // Discover the bracket before MaxPreps/LegitGM try to match the fixture.
  records=await collectIolani(schoolId,records,old?.games,read,report,now,postgameOnly?due.get(schoolId):undefined);
  // Supplements only confirm finals for a unique, previously identified fixture.
  const isProvidence=schoolId==='providence-tn-varsity';
  const isWasatch=schoolId==='wasatch-national';
  const scoreSource=isProvidence?BALLFROG_URL:isWasatch?WASATCH_MAXPREPS.url:prepUrl(schoolId);
  const scoreBase=records?.length?records:old?.games;
  if(scoreSource&&scoreBase?.some(row=>row.schoolId===schoolId&&!row.scheduleStatus&&
      (row.state==='pre'&&(isProvidence||row.date<=day(now))||
       isProvidence&&row.sourceUrl?.startsWith('https://www.maxpreps.com/')))){
   const provider=isProvidence?'ballfrog':isWasatch?'maxpreps-finals':'neprep-finals';
   try{
    const body=await read(scoreSource);
    const finals=isProvidence?parseBallfrog(body,{includeSchedule:true,onWarning:message=>report(provider,'warning',message)}):isWasatch?
     parseMaxPreps(schoolId,body,scoreSource).filter(row=>row.state==='post'):parsePrepFinals(schoolId,body);
    const confirmed=applyFinals(schoolId,scoreBase,finals,{now,onConflict:message=>report(provider,'warning',message)});
    if(confirmed.updated||confirmed.conflicts||confirmed.tipoffs)records=confirmed.games;
    report(provider,'ok',`${confirmed.tipoffs||0} exact varsity tipoffs enriched`,confirmed.updated);
   }catch(error){report(provider,'error',error.message);}
  }
  // Only follow links from the registered team page. Bound work and require a
  // current known matchup, exact player name, final scores and consistent box.
  if(records?.length&&LEGIT_TEAMS[schoolId]){
   try{
    const teamUrl=`https://legitgm.com/stats/team?team=${LEGIT_TEAMS[schoolId].id}`;
    const body=await read(teamUrl);
    const links=[...new Set([...body.matchAll(/href="(\/stats\/game\/[a-f0-9-]{36})(?:\/print)?"/gi)].map(m=>m[1]))].slice(0,4);
    let matched=0;
    const pending=records.filter(r=>r.schoolId===schoolId&&r.date<=day(now)&&r.date>=day(now.getTime()-7*86400000)&&(!postgameOnly||due.get(schoolId)?.has(checkKey(r))));
    for(const link of pending.length?links:[]){
     const url='https://legitgm.com'+link+'/print',html=await read(url);
     for(let i=0;i<records.length;i++)if(pending.includes(records[i])){
      try{records[i]=parseLegitBox(html,records[i],url);matched++;break;}catch{/* Another date/opponent or inconsistent data is never imported. */}
     }
    }
    report('legitgm',matched?'ok':'pending',matched?null:'no verified current matchup/player statistics found',matched);
   }catch(error){report('legitgm','error',error.message);}
  }
  if(LEGIT_TEAMS[schoolId]&&(!postgameOnly||due.has(schoolId))){
   try{
    const input=await read(NIKE_FIXTURES);
    nikeFixtures ||= parseNikeFixtures(input);
    records=await collectNike(schoolId,records||old?.games||[],previousNikeRecords,nikeFixtures,read,
     {now,due:postgameOnly?due.get(schoolId):undefined,onWarning:message=>report('nike-eybl','warning',message)});
    const count=records.filter(row=>row.sourceNativeId?.startsWith('nike-')).length;
    report('nike-eybl',count?'ok':'pending',null,count);
   }catch(error){report('nike-eybl','error',error.message);}
  }
  records=await collectOrganizers(schoolId,records,old?.games,read,report,now,postgameOnly?due.get(schoolId):undefined);
  // A targeted probe is not an authoritative replacement for the season.
  if(postgameOnly&&records?.length&&old){
   const missing=old.games.filter(g=>g.state==='pre'&&!records.some(r=>same(r,g)||
    r.date===g.date&&r.schoolId===g.schoolId&&r.opponentSchoolId&&r.opponentSchoolId===g.opponentSchoolId));
   records=[...records,...missing];
  }
  // A newly discovered game may already be over on the very first full run.
  if(!postgameOnly&&records?.length){
   const fresh=dueSchools({schools:[{schoolId,games:records}]},now).get(schoolId);
   if(fresh)mediaDue.set(schoolId,new Set([...(mediaDue.get(schoolId)||[]),...fresh]));
  }
  // Media may only supplement an already known exact fixture. A single cached
  // listing is shared across every due school; only followed articles are read.
  if(mediaDue.has(schoolId)){
   try{
    const baseRecords=records?.length?records:old?.games;
    if(baseRecords?.length){
     const members=HIGH_SCHOOL_PLAYERS.filter(p=>p.schoolId===schoolId);
     const names=members.flatMap(p=>[p.name,p.englishName,...(p.aliases||[])]);
     const feeds=[LISTING,...HUPU_LISTINGS];
     if(baseRecords.some(r=>r.id.includes('iolani')&&mediaDue.get(schoolId).has(checkKey(r))))feeds.push(DAILY_ARCHIVE);
     const listings=await Promise.allSettled(feeds.map(async listing=>({listing,
      links:parseMediaListing(await read(listing),names,listing)})));
     const hupuLinks=[],zhiboLinks=[];
     for(const [index,result] of listings.entries()){
      const source=index===0?'zhibo8-listing':'hupu-listing';
      if(result.status==='rejected'){report(source,'error',result.reason.message);continue;}
      const links=index===0?zhiboLinks:hupuLinks;
      for(const link of result.value.links)if(!links.some(prior=>prior.url===link.url))links.push(link);
      report(source,result.value.links.length?'ok':'pending',null,result.value.links.length);
     }
     const allLinks=Array.from({length:Math.max(hupuLinks.length,zhiboLinks.length)},(_,index)=>
      [hupuLinks[index],zhiboLinks[index]].filter(Boolean)).flat();
     const attempts=Math.min(...[...mediaDue.get(schoolId)].map(key=>previous?.postgameChecks?.[key]?.attempts||0));
     const quota=postgameOnly?2:1;
     const offset=allLinks.length?(attempts*quota)%allLinks.length:0;
     const links=[...allLinks.slice(offset),...allLinks.slice(0,offset)].slice(0,quota);
     const proposals=new Map();
     for(const link of links){
      if(!cache.has(link.url)&&mediaReads>=(postgameOnly?6:HIGH_SCHOOL_PLAYERS.length))break;
      if(!cache.has(link.url))mediaReads++;
      try{
       const evidence=parseMediaPage(await read(link.url),link.url);
       const inspection=evidence?inspectMediaResult(evidence,baseRecords,now):{result:null,reason:'article_parse_failed'};
       if(!inspection.result){
        const {reason,candidate,storedScore,reportedScore}=inspection;
        sources.push({schoolId,source:'media-article',status:'warning',reason,sourceUrl:link.url,
         ...(candidate?{gameId:candidate.id,storedScore,reportedScore,candidate:{players:candidate.players.map(p=>({playerId:p.playerId,stats:p.stats}))}}:{})});
        continue;
       }
       const candidate=inspection.result;if(!mediaDue.get(schoolId).has(checkKey(candidate)))continue;
       if(!proposals.has(candidate.id))proposals.set(candidate.id,[]);proposals.get(candidate.id).push(candidate);
      }catch(error){sources.push({schoolId,source:'media-article',status:'warning',reason:'article_fetch_failed',sourceUrl:link.url,message:error.message});}
     }
     let imported=0;
     for(const [id,candidates]of proposals){
      const first=candidates[0];
      const conflict=candidates.some(c=>c.schoolScore!==first.schoolScore||c.opponentScore!==first.opponentScore||c.players.some(p=>{
       const old=first.players.find(o=>o.playerId===p.playerId);return Object.entries(p.stats||{}).some(([k,v])=>old?.stats?.[k]!=null&&String(old.stats[k])!==String(v));
      }));
      if(conflict){report('media-identity','warning','conflicting reports; original data retained',0);continue;}
      candidates.sort((a,b)=>b.players.reduce((n,p)=>n+Object.keys(p.stats||{}).length,0)-a.players.reduce((n,p)=>n+Object.keys(p.stats||{}).length,0));
      records=(records||baseRecords).map(r=>r.id===id?candidates[0]:r);imported++;
     }
     report('verified-media',imported?'ok':'pending',imported?null:'no unambiguous current report',imported);
    }
   }catch(error){report('verified-media','error',error.message);}
  }
  // The reviewed opening-round report has already moved off the front page.
  // Replay only its player section against the confirmed official result.
  if(schoolId==='wasatch-national'&&records?.length){
   const opening=records.find(g=>g.id==='seed2027-wasatch-iolani-kahuku'&&g.state==='post'&&
    g.sourceUrl==='https://iolaniclassic.com/boys-schedule-26/'&&!g.players?.length);
   if(opening){
    const {result}=inspectMediaResult(require('./high-school-lib/kahuku-2026-report.json'),[opening],now);
    if(result)records=records.map(g=>g===opening?result:g);
   }
  }
  if(accessed.has(schoolId))schoolChecks[schoolId]={attemptedAt:now.toISOString(),status:records?.length?'ok':'source_error'};
  try{
   const entry=publishSchool(old,records?.length?{schoolId,games:records}:null,now,(row,message)=>
    sources.push({schoolId,source:'publication',status:'warning',reason:'source_conflict',gameId:row.id,message}));
   if(entry)schools.push(entry);
  }catch(error){report('publication','error',error.message);const entry=publishSchool(old,null,now);if(entry)schools.push(entry);}
  for(const record of old?.games||[])if(due.get(schoolId)?.has(checkKey(record))){
   const g=normalizeRecord(record),last=postgameChecks[checkKey(record)];postgameChecks[checkKey(record)]={startsAt:g.startsAt,sourceDate:record.date,lastCheckedAt:now.toISOString(),attempts:Math.min((last?.startsAt===g.startsAt?last.attempts||0:0)+1,100)};
  }
 }
 for(const [key,check]of Object.entries(postgameChecks))
  if(!Object.hasOwn(TRACKED_SCHOOLS,key.split(':')[0])||now.getTime()-Date.parse(check.lastCheckedAt)>8*86400000)delete postgameChecks[key];
 const result={schemaVersion:1,league:LEAGUE,season:SEASON,generatedAt:now.toISOString(),schools,sources,postgameChecks,schoolChecks};
 validateSnapshot(result,now);return result;
}
async function publishSnapshot(snapshot,{file=FILE,now=new Date(),allowCheckpoints=false}={}){
 validateSnapshot(snapshot,now);
 if(!snapshot.schools.some(s=>s.mode==='automatic'&&s.fetchedAt===snapshot.generatedAt)&&
    !(allowCheckpoints&&Object.values(snapshot.postgameChecks||{}).some(c=>c.lastCheckedAt===snapshot.generatedAt)))
   throw new Error('no current automatic source succeeded; existing publication retained');
 await fs.mkdir(path.dirname(file),{recursive:true});
 await fs.writeFile(file+'.tmp',JSON.stringify(snapshot,null,2)+'\n');await fs.rename(file+'.tmp',file);
}
async function main(){
 let previous=null;
 try{previous=JSON.parse(await fs.readFile(FILE,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 const schoolIds=process.env.HIGH_SCHOOL_IDS?process.env.HIGH_SCHOOL_IDS.split(','):undefined;
 const snapshot=await collect({previous,postgameOnly:process.argv.includes('--postgame'),schoolIds});
 if(snapshot===previous){console.log('No high school postgame checks due; no source requests or publication.');return;}
 console.log(JSON.stringify({sources:snapshot.sources},null,2));
 await publishSnapshot(snapshot,{allowCheckpoints:process.argv.includes('--postgame')});
 console.log(JSON.stringify({schools:snapshot.schools.map(s=>({schoolId:s.schoolId,games:s.games.length,fetchedAt:s.fetchedAt})),sources:snapshot.sources},null,2));
 if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,
  snapshot.schools.map(s=>`${s.schoolId}: ${s.games.length} games; source checked ${s.fetchedAt}`).join('\n\n'));
}
module.exports={collect,publishSchool,publishSnapshot,dueSchools};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
