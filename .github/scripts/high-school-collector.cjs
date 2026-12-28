'use strict';
const fs=require('node:fs/promises');const path=require('node:path');
const {SCHOOLS,TRACKED_SCHOOLS,SEASON,LEAGUE,HIGH_SCHOOL_PLAYERS,isInactiveHighSchoolPlayer}=require('./high-school-lib/high-school-roster');
const {SEEDS}=require('./high-school-lib/high-school-schedule-seeds');
const {parseSchoolSchedule}=require('./high-school-lib/high-school-sources');
const palos=require('./high-school-lib/high-school-palos-verdes');
const {palosSchedule}=require('./high-school-lib/high-school-gamebook');
const {validateSnapshot,seedVerifiedAt}=require('./high-school-lib/high-school-snapshot');
const {fetchOfficialSource}=require('./high-school-lib/official-source-fetch');
const {createReader}=require('./high-school-collector-backoff.cjs');
const {MAXPREPS,WASATCH_MAXPREPS,LEGIT_TEAMS,parseMaxPreps,parseLegitBox,mergeSchedules}=require('./high-school-lib/high-school-external');
const {collectBellaVista}=require('./high-school-lib/high-school-bella-vista');
const {collectNotreDame}=require('./high-school-lib/high-school-neprep');
const {reconcileNotreDame,isNotreDameFixture,reconcileNotreDameChecks}=require('./high-school-lib/high-school-notre-dame');
const {normalizeRecord,gameTime}=require('./high-school-lib/high-school-records');
const {recoverHighSchoolDeadline,highSchoolTiming}=require('./high-school-lib/high-school-postgame');
const {inspectMediaResult,isMediaUrl,dailyFinalDay,DAILY_AUTHOR}=require('./high-school-lib/high-school-media-evidence');
const {DAILY_PAGES,ZHIBO_ARCHIVE,DAILY_ARCHIVE,LISTING,HUPU_LISTINGS,parseMediaListing,parseMediaPage}=require('./high-school-media.cjs');
const {BALLFROG_URL,prepUrl,parseBallfrog,parsePrepFinals,applyFinals}=require('./high-school-lib/high-school-result-sources');
const {NIKE_FIXTURES,NIKE_BOX_PREFIX,parseNikeFixtures,collectNike}=require('./high-school-lib/high-school-nike');
const {needsIolani,collectIolani,shareIolaniFinals,url:iolaniUrl}=require('./high-school-lib/high-school-iolani');
const {fillPrepSchedule}=require('./high-school-lib/high-school-result-sources');
const {collectNashville}=require('./high-school-lib/high-school-nashville');
const {collectSupplements}=require('./high-school-lib/high-school-supplements');
const {reconcileReviewed,reconcileReviewedChecks,nikeIdentity,nikeDue,reviewedId}=require('./high-school-collector-identities.cjs');
const {collectOrganizers,organizerFor,preferOrganizerScore}=require('./high-school-lib/high-school-tournaments');
const tournamentReports=new Map(Object.entries({
 'seed2027-wasatch-iolani-kahuku':require('./high-school-lib/kahuku-2026-report.json'),
 ...require('./high-school-lib/tournament-2026-reports.json')
}));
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
 if(a.id!==b.id&&(reviewedId(a)||reviewedId(b)))return false;
 const sourceId = maxPrepsGame(a);
 const name = row => row.opponent.replace(/\s*\*+$/, '').trim().toLowerCase();
 return !!sourceId && sourceId === maxPrepsGame(b) &&
  a.schoolId === b.schoolId && a.date === b.date && name(a) === name(b);
}
const same=(a,b)=>a.id===b.id||sameMaxPrepsGame(a,b)||
 !reviewedId(a)&&!reviewedId(b)&&
 !isNotreDameFixture(a)&&!isNotreDameFixture(b)&&
 a.schoolId===b.schoolId&&a.date===b.date&&a.opponent.toLowerCase()===b.opponent.toLowerCase()&&
 (!maxPrepsGame(a)||!maxPrepsGame(b)||maxPrepsGame(a)===maxPrepsGame(b));
const {checkKey,classifyGap,stillNeedsData,planSources,detailBudget,nikeReviews}=require('./high-school-collector-plan.cjs');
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
 // Until a fresh publication resolves aliases, honor both source deadlines.
 // A school still gets a single slot and each source URL is read at most once.
 for(const entry of trackedEntries(previous))for(const record of entry.games||[]){
  try{const next=recoverHighSchoolDeadline(timing(record,previous),now);if(!next||next.getTime()>now.getTime())continue;
   if(!due.has(entry.schoolId))due.set(entry.schoolId,new Set());due.get(entry.schoolId).add(checkKey(record));
  }catch{/* Unverified identities/timing cannot create postgame work. */}
 }
 return due;
}
function statsOnly(entry,checks,now,checkpoints){
 // A partial check cannot confirm the absence of a fixture. Notre Dame
 // needs both pages to reconcile native ids and withdrawn games.
 if(!checks?.size||entry?.mode!=='automatic'||
    !(Date.parse(entry.fetchedAt)>now.getTime()-86400000))return false;
 for(const row of entry.games){
  const key=checkKey(row);
  if(checks.has(key)){
   if(row.state!=='post'||row.scheduleStatus||isMediaUrl(row.sourceUrl)||isNotreDameFixture(row))return false;
   // These score feeds have no player data. Keep the initial confirmation
   // and full-discovery passes, plus the exact alias and stale-data checks.
   if((row.schoolId==='notre-dame-prep-ny'||row.sourceUrl?.startsWith('https://www.maxpreps.com/'))&&
      !(checkpoints?.[key]?.attempts>=2))return false;
  }
  // A second game may have started since the last publication and need
  // its own source even if it has not yet reached the next checkpoint.
  if(row.state==='pre'&&!row.scheduleStatus&&row.date<=day(now)&&row.date>=day(now.getTime()-8*86400000)){
   if(!row.localTime)return false;
   try{if(Date.parse(gameTime(row).startsAt.replace(' ','T')+'Z')<=now.getTime())return false;}
   catch{return false;}
  }
 }
 return true;
}
function boxLinks(html,attempts,limit,pending){
 const links=[...new Set([...html.matchAll(/href="(\/stats\/game\/[a-f0-9-]{36})(?:\/print)?"/gi)].map(m=>m[1]))];
 // Only reuse a direct game URL if this fresh team page still links it.
 // Never spend the last slot on a report for a different known game.
 const direct=links.filter(link=>pending.some(g=>g.sourceUrl==='https://legitgm.com'+link+'/print'));
 const directOnly=pending.every(g=>g.sourceUrl?.startsWith('https://legitgm.com/stats/game/'));
 const choices=directOnly?direct:links;
 if(limit<4||directOnly||direct.length){
  if(!choices.length)return [];
  const offset=attempts*limit%choices.length;
  const rotated=[...choices.slice(offset),...choices.slice(0,offset)];
  const pinned=direct.length<limit?direct:[];
  return [...new Set([...pinned,...rotated])].slice(0,limit);
 }
 if(links.length<=4||!attempts)return links.slice(0,4);
 const rest=links.slice(2),offset=attempts*2%rest.length;
 return [...links.slice(0,2),rest[offset],rest[(offset+1)%rest.length]];
}
const upgradesMedia=(old,row)=>isMediaUrl(old.sourceUrl)&&!isMediaUrl(row.sourceUrl)&&
 row.date===old.date&&row.schoolId===old.schoolId&&row.opponent===old.opponent;
function playerConflict(old,row){
 for(const player of row.players||[]){
  const prior=old.players?.find(p=>p.playerId===player.playerId);
  if(prior&&(prior.stats&&player.dnp||prior.dnp&&player.stats))return 'DNP/ready statistics conflict';
  if(prior?.stats&&player.stats&&Object.entries(player.stats).some(([k,v])=>prior.stats[k]!=null&&String(prior.stats[k])!==String(v)))
   return 'confirmed player statistics conflict';
 }
}
function publishSchool(previous,current,now,onConflict){
 if(!current){
  if(!previous||previous.mode!=='verified-seed'&&now.getTime()-Date.parse(previous.fetchedAt)>72*3600000)return null;
  return previous;
 }
 if(current.games.every(g=>g.bootstrap===true)&&previous?.games.some(g=>g.bootstrap!==true)){
   const retained=publishSchool(previous,null,now);
   if(retained||current.schoolId!==palos.schoolId)return retained;
   // The dated baseline can still be published after dynamic sources expire.
   // The backend rejects an older source for an already imported schedule.
   previous=null;
 }
 if(previous?.games.some(isNotreDameFixture)&&(Date.parse(previous.fetchedAt)>=now.getTime()||
   current.games.every(row=>previous.games.includes(row))))return publishSchool(previous,null,now);
 ({previous,current}=reconcileNotreDame(previous,current,now,onConflict));
 ({previous,current}=reconcileReviewed(previous,current,now,onConflict));
 const preserveFinal = (row, old) => {
  if(!old||old.state!=='post')return row;
  if(row===old&&reviewedId(row))return row;
  // A reviewed bootstrap final cannot overwrite an enriched publication or
  // acquire extra properties from an earlier run (the full seed is pinned).
  if(row.schoolId===palos.schoolId&&row.bootstrap)return old;
  const retained = sameMaxPrepsGame(row, old) ? { ...old, id: row.id, opponent: row.opponent } : old;
  if(row.state==='pre')return retained;
  const officialUpgrade=upgradesMedia(old,row);
  const conflict=message=>{
   if(!onConflict)throw new Error(message);
   onConflict(row,message);
   return old.id !== row.id && sameMaxPrepsGame(row, old) ? row : retained;
  };
  if(isNotreDameFixture(old)&&old.localTime&&['schoolId','season','date','timeZone','localTime','venue','location','opponent']
   .some(field=>row[field]!==old[field]))return conflict('Notre Dame confirmed fixture identity conflict');
  if(row.schoolScore!==old.schoolScore||row.opponentScore!==old.opponentScore){
   if(!isNotreDameFixture(row)&&preferOrganizerScore(old,row))return row;
   if(!officialUpgrade)return conflict('confirmed final score conflict');
   return {...row,evidence:undefined};
  }
  if(officialUpgrade&&(!old.evidence||row.players?.length))return row;
  // An official tipoff can place a previously date-only roundup before the
  // game. Keep the final and any independently verified statistics.
  if(old.evidence?.publisher===DAILY_AUTHOR&&old.date===row.date&&old.opponent===row.opponent&&
     dailyFinalDay(old)&&!dailyFinalDay(row)&&
     !isMediaUrl(row.sourceUrl)&&!inspectMediaResult(old.evidence,[{...row,players:[],evidence:undefined}],now).result){
   onConflict?.(row,'daily report no longer matches verified fixture');
   const players=(old.players||[]).flatMap(player=>{
    if(!player.stats)return [player];
    const fields=Object.keys(player.stats).filter(k=>!isMediaUrl(player.statSources?.[k]||old.sourceUrl));
    if(!fields.length)return [];
    return [{...player,stats:Object.fromEntries(fields.map(k=>[k,player.stats[k]])),
     statSources:Object.fromEntries(fields.map(k=>[k,player.statSources?.[k]||old.sourceUrl]))}];
   });
   old={...old,players,evidence:undefined};
  }
  if(old.evidence&&!row.players?.length&&old.date===row.date&&old.opponent===row.opponent)
   return {...row,players:old.players,evidence:old.evidence};
  const disagreement=playerConflict(old,row);
  if(disagreement)return conflict(disagreement);
  // Full rebuilds may independently rediscover a different article.
  // Merge official fields first, then replay only the new article against
  // the retained one so no field outlives its proof.
  const compareReports=old.evidence&&row.evidence&&old.sourceUrl===row.sourceUrl&&
   old.date===row.date&&old.opponent===row.opponent;
  const players=new Map((old.players||[]).map(p=>[p.playerId,p]));
  for(const player of row.players||[]){
   const prior=players.get(player.playerId);
   if(!compareReports){
    players.set(player.playerId,prior?.stats&&player.stats?{...prior,...player,stats:{...prior.stats,...player.stats}}:player);
    continue;
   }
   if(player.dnp){players.set(player.playerId,player);continue;}
   const verified=Object.keys(player.stats||{}).filter(k=>!isMediaUrl(player.statSources?.[k]||row.sourceUrl));
   if(!verified.length)continue;
   const stats={...prior?.stats},statSources={...prior?.statSources};
   for(const k of verified){
    stats[k]=player.stats[k];
    statSources[k]=player.statSources?.[k]||row.sourceUrl;
   }
   players.set(player.playerId,{playerId:player.playerId,stats,statSources});
  }
  if(compareReports){
   const base={...row,players:[...players.values()],evidence:old.evidence};
   const compared=inspectMediaResult(row.evidence,[base],now);
   if(!compared.result)return conflict('confirmed media statistics conflict');
   return compared.result;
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
 const result={...current,mode,fetchedAt:mode==='verified-seed'?seedVerifiedAt(current.schoolId):now.toISOString(),games};
 validateSnapshot({schemaVersion:1,league:LEAGUE,season:SEASON,generatedAt:now.toISOString(),schools:[result]},now);
 return result;
}
async function defaultFetch(url){
 const contentTypes=url===BALLFROG_URL||url===NIKE_FIXTURES||url.startsWith(NIKE_BOX_PREFIX)?['application/json']:['text/html','application/pdf','text/calendar'];
 const result=await fetchOfficialSource(url,new URL(url).hostname,{timeoutMs:12000,maxBytes:3*1024*1024,contentTypes});
 return result.body.toString('utf8');
}
// The three registered public pages require no credentials. An explicit false
// can pause one source independently without disabling the others.
function supplementSettings(env={}){
 const enabled=value=>value==null||value===''||/^true$/i.test(value);
 return {
  bellaVistaSchool:enabled(env.HS_BELLA_VISTA_SCHOOL_APPROVED),
  grindSession:enabled(env.HS_GRIND_SESSION_APPROVED),
  opponentSchedule:enabled(env.HS_OPPONENT_SCHEDULE_APPROVED),
 };
}
async function collect({now=new Date(),previous=null,fetchText=defaultFetch,postgameOnly=false,schoolIds,
 palosGamebookApproved=false,palosMaxPrepsApproved=false,supplements={}}={}){
 if(schoolIds!==undefined&&(!postgameOnly||!Array.isArray(schoolIds)||!schoolIds.length||schoolIds.length>3||
  new Set(schoolIds).size!==schoolIds.length||schoolIds.some(id=>!Object.hasOwn(SCHOOLS,id))))throw Error('invalid high school dispatch scope');
 const due=dueSchools(previous,now);
 const lastCheck=schoolId=>Math.min(...[...(due.get(schoolId)||[])].map(key=>Date.parse(previous?.postgameChecks?.[key]?.lastCheckedAt)||0));
 const ready=[...due.keys()].filter(id=>!schoolIds||schoolIds.includes(id)).sort((a,b)=>lastCheck(a)-lastCheck(b));
 const urgent=ready.filter(id=>previous.schools.find(e=>e.schoolId===id).games.some(
  g=>g.state!=='post'&&due.get(id).has(checkKey(g)))).slice(0,2);
 const selected=new Set([...urgent,...ready.filter(id=>!urgent.includes(id))].slice(0,3));
 if(postgameOnly&&!selected.size)return previous;
 const enabledSupplements={...supplementSettings(),...supplements};
 // A full refresh also checks recent incomplete fixtures between postgame
 // checkpoints. Cheap postgame probes retain their no-work/no-request behavior.
 const mediaDue=postgameOnly?new Map(due):dueSchools(previous?{...previous,postgameChecks:{}}:null,now);
 const sources=[],schools=[],today=day(now);
 // One shared older page per run, even when several schools have gaps.
 const dailyPage=postgameOnly||!previous?DAILY_ARCHIVE:DAILY_PAGES[Math.floor(+now/43200000)%DAILY_PAGES.length];
 let mediaReads=0;
 let nikeFixtures,iolaniBracket;
 const reviews=nikeReviews(previous,now);
 const previousNikeRecords=trackedEntries(previous).flatMap(entry=>entry.games).map(nikeIdentity);

 const postgameChecks={...(previous?.postgameChecks||{})};
 const schoolChecks=Object.fromEntries(Object.entries(previous?.schoolChecks||{}).filter(([id,check])=>
  Object.hasOwn(TRACKED_SCHOOLS,id)&&now.getTime()-Date.parse(check.attemptedAt)<72*3600000));
 const accessed=new Set();let activeSchool=null;
 const {read,cache,skipped,sourceBackoff}=createReader({previous,now,fetchText,onAccess:()=>accessed.add(activeSchool)});
 // Fetch in deadline/score order but publish in stable roster order.
 const roster=Object.keys(TRACKED_SCHOOLS);
 const work=postgameOnly?[...new Set([...selected,...roster])]:roster;
 for(const schoolId of work){
  const school=TRACKED_SCHOOLS[schoolId];
  activeSchool=schoolId;
  const isPalos=schoolId===palos.schoolId;
  if(isPalos&&now.getTime()<Date.parse(palos.verifiedAt))continue;
  const old=previous?.schools?.find(s=>s.schoolId===schoolId);let records=null;
  if(postgameOnly&&!selected.has(schoolId)){const retained=publishSchool(old,null,now);if(retained)schools.push(retained);continue;}
  const checks=postgameOnly?due.get(schoolId):undefined;
  const onlyStats=statsOnly(old,checks,now,previous?.postgameChecks);
  const plan=planSources(old,checks,previous?.postgameChecks,now);
  let statsRead=false,completePrep=false;
  const report=(source,status,message,games)=>{
   const cooldown=skipped.get(message);
   if((onlyStats||isPalos)&&!cooldown&&['maxpreps','gamebook','legitgm','nike-eybl','grind-session','iolani','organizer','zhibo8-listing','hupu-listing'].includes(source)){
    // Shared URLs are read once, but each school actually examined the response.
    accessed.add(schoolId);
    if(status==='ok'||status==='pending')statsRead=true;
   }
   sources.push({schoolId,source,...(cooldown||{status,message,games})});
  };
  // The independent organizer and school hosts can overlap. The same cached
  // promise (including a rejection) is consumed and reported by collectIolani.
  if(needsIolani(schoolId,old?.games,now,plan.scores))read(iolaniUrl).catch(()=>{});
  try{
   if(onlyStats)records=old.games.slice();
   else if(schoolId==='bella-vista'){
    const calendar=await collectBellaVista(read,report);
    const seeds=SEEDS.filter(r=>r.schoolId===schoolId||r.opponentSchoolId===schoolId).map(r=>({...r,bootstrap:true}));
    records=mergeSchedules(seeds,calendar,{onConflict:message=>report('calendar-identity','warning',message)});
   }
   else if(schoolId==='notre-dame-prep-ny'){
    records=await collectNotreDame(read,report);
    completePrep=true;
   }
   else if(isPalos){
    records=await palosSchedule({previous:old,read,report,verifyBoxes:!postgameOnly&&palosGamebookApproved===true});
    report('verified-seed','ok','2026-12-27 reviewed varsity schedule',records.length);
   }
   else if(school.adapter){records=parseSchoolSchedule(schoolId,await read(school.url));report('official','ok',null,records.length);}
   else if(school.seed){
    records=SEEDS.filter(r=>r.schoolId===schoolId||r.opponentSchoolId===schoolId).map(r=>({...r,bootstrap:true}));
    if(!records.length)throw new Error('verified seeds missing');
    const page=await read(schoolId==='wasatch-national'?school.url:records[0].sourceUrl);
    if(schoolId==='wasatch-national'&&!page.includes('2026-27-Schedule.pdf'))throw new Error('reviewed schedule link is no longer present');
    report('verified-seed','ok','2026-11-11 transcription; source availability rechecked',records.length);
   }else report('official','pending','awaiting a verified schedule for this exact squad',0);
  }catch(error){report('official','error',error.message);records=null;}
  const hasFinal=row=>row.state==='post'||old?.games?.some(g=>g.state==='post'&&g.schoolId===row.schoolId&&
   g.season===row.season&&g.id===row.id&&g.date===row.date&&g.opponent===row.opponent);
  if(!onlyStats&&MAXPREPS[schoolId]&&(!isPalos||palosMaxPrepsApproved===true)){
   try{
    // Never suppress a fallback when the school page failed or a score is
    // outstanding in the retained or freshly transcribed schedule.
    const optional=isPalos||!!records?.length&&![...records,...old?.games||[]].some(g=>
     g.schoolId===schoolId&&!g.scheduleStatus&&g.date<=today&&!hasFinal(g));
    const extra=parseMaxPreps(schoolId,await read(MAXPREPS[schoolId].url,{optional}),MAXPREPS[schoolId].url,{known:records||old?.games||[],now});
    if(extra.length){
     let accepted=0;
     const merged=mergeSchedules(records||old?.games||[],extra,{onAccepted:()=>accepted++,
      onConflict:message=>report('maxpreps-identity','warning',message)});
     if(accepted){
      records=merged;
      report('maxpreps','ok',null,accepted);
     }else report('maxpreps','error','no unambiguous fixture',0);
    }
    else report('maxpreps','pending','no individually dated current matchups',0);
   }catch(error){report('maxpreps','error',error.message);}
  }
  if(!postgameOnly)records=await fillPrepSchedule(schoolId,records,old?.games,read,report);
  // Discover the bracket before MaxPreps/LegitGM try to match the fixture.
  records=await collectIolani(schoolId,records,old?.games,read,report,now,plan.scores,
   bracket=>{iolaniBracket=bracket;});
  // Supplements only confirm finals for a unique, previously identified fixture.
  const isProvidence=schoolId==='providence-tn-varsity';
  const isWasatch=schoolId==='wasatch-national';
  const scoreSource=isProvidence?BALLFROG_URL:isWasatch?WASATCH_MAXPREPS.url:prepUrl(schoolId);
  const scoreBase=records?.length?records:old?.games;
  const canCheck=row=>{
   if(row.date>today||row.scheduleStatus)return false;
   // Unknown times have a placeholder, never a real tipoff. Preserve date-only checks.
   if(!row.localTime||row.state==='post')return true;
   try{
    const {startsAt}=gameTime(row);
    return Date.parse(startsAt.replace(' ','T')+'Z')<=now.getTime();
   }catch{return true;} // Leave validation to the normal importer when the tipoff is uncertain.
  };
  // The school PDF is rebuilt as pre on every run. A bracket may also omit
  // a prior score. Only skip a final that publication retains for this exact fixture.
  const needsWasatchScore=row=>!hasFinal(row)&&canCheck(row);
  if(!onlyStats&&scoreSource&&scoreBase?.some(row=>row.schoolId===schoolId&&!row.scheduleStatus&&
      (row.state==='pre'&&(isProvidence||(isWasatch?needsWasatchScore(row):row.date<=today))||
       isProvidence&&row.sourceUrl?.startsWith('https://www.maxpreps.com/')))){
   const provider=isProvidence?'ballfrog':isWasatch?'maxpreps-finals':'neprep-finals';
   try{
    // Only a successful organizer read covering every pending Wasatch fixture
    // makes the secondary score feed optional. Saved fixtures do not count.
    const optional=isWasatch&&scoreBase.every(row=>row.schoolId!==schoolId||!needsWasatchScore(row)||iolaniBracket?.includes(row));
    const body=await read(scoreSource,{optional});
    const finals=isProvidence?parseBallfrog(body,{includeSchedule:true,onWarning:message=>report(provider,'warning',message)}):isWasatch?
     parseMaxPreps(schoolId,body,scoreSource).filter(row=>row.state==='post'):parsePrepFinals(schoolId,body);
    const confirmed=applyFinals(schoolId,scoreBase,finals,{now,onConflict:message=>report(provider,'warning',message)});
    if(confirmed.updated||confirmed.conflicts||confirmed.tipoffs)records=confirmed.games;
    report(provider,'ok',`${confirmed.tipoffs||0} exact varsity tipoffs enriched`,confirmed.updated);
   }catch(error){report(provider,'error',error.message);}
  }
  // Prefer the official event and box over blind team-page detail reads.
  let nikeUnavailable=false;
  if(LEGIT_TEAMS[schoolId]&&plan.nike){
   try{
    const input=await read(NIKE_FIXTURES);
    nikeFixtures ||= parseNikeFixtures(input);
    const boxes=new Map();
    records=await collectNike(schoolId,(records||old?.games||[]).map(nikeIdentity),previousNikeRecords,nikeFixtures,read,
     {now,due:nikeDue(checks,old),shouldReadBox:reviews.shouldReadBox,onBoxRead:(game,row)=>boxes.set(row,game),onWarning:message=>report('nike-eybl','warning',message)});
    // A box rejected at publication cannot close the fallback paths. Use
    // the last trusted line to check those sources for compatible additions.
    if(boxes.size)records=records.map(row=>{
     const game=boxes.get(row);
     if(!game)return row;
     const prior=plan.saved.get(checkKey(row));
     const message=prior?.state==='post'&&!upgradesMedia(prior,row)&&playerConflict(prior,row);
     if(message){
      sources.push({schoolId,source:'publication',status:'warning',reason:'source_conflict',gameId:row.id,message});
      return prior;
     }
     if(!row.evidence)reviews.onBoxRead(game,row);
     return row;
    });
    const count=records.filter(row=>row.sourceNativeId?.startsWith('nike-')).length;
    report('nike-eybl',count?'ok':'pending',null,count);
   }catch(error){nikeUnavailable=true;report('nike-eybl','error',error.message);}
  }
  if(isProvidence)records=await collectNashville(records,old?.games,read,report,now,checks);
  records=await collectOrganizers(schoolId,records,old?.games,read,report,now,plan.scores);
  const details=detailBudget(read,cache,skipped);
  if(LEGIT_TEAMS[schoolId]&&Object.values(enabledSupplements).some(flag=>flag===true)){
   try{
    records=await collectSupplements(schoolId,records,{read:details.supplement,now,due:checks,
     report,previous:old,budget:details.remaining-1,enabled:enabledSupplements});
   }catch(error){report('supplements','error',error.message);}
  }
  // Only follow links from the registered team page. Bound work and require a
  // current known matchup, exact player name, final scores and consistent box.
  // An evening or unknown tipoff can put the last scheduled check on UTC day +8.
  const recent=day(now.getTime()-7*86400000);
  // A failed team calendar must not hide an already verified matchup from
  // the box feed. Retaining that matchup by itself is not a successful read.
  const boxSlate=records?.length?records:postgameOnly&&old?.mode==='automatic'&&
   Date.parse(old.fetchedAt)>now.getTime()-72*3600000?old.games.slice():null;
  const pending=LEGIT_TEAMS[schoolId]&&boxSlate?.filter(r=>r.schoolId===schoolId&&
   (due.get(schoolId)?.has(checkKey(r))||!postgameOnly&&r.date>=recent)&&canCheck(r)&&stillNeedsData(r,plan.saved));
  if(pending?.length){
   try{
    const teamUrl=`https://legitgm.com/stats/team?team=${LEGIT_TEAMS[schoolId].id}`;
    const body=await read(teamUrl,{optional:pending.every(hasFinal)});
    const attempts=checks?Math.min(...[...checks].map(key=>previous?.postgameChecks?.[key]?.attempts||0)):0;
    // Keep broad discovery for missing scores and absent players. Once a
    // partial line has been checked twice, rotate two reports per probe.
    const partial=pending.every(row=>classifyGap(row).kind==='fields');
    const links=boxLinks(body,attempts,Math.min(details.remaining,partial&&attempts>=2?2:4),pending);
    let matched=0;
    for(const link of links){
     const url='https://legitgm.com'+link+'/print';
     let html;
     try{html=await read(url);}
     catch(error){
      if(![404,410].includes(error.status))throw error;
      report('legitgm','warning','game report unavailable');continue;
     }
     for(let i=0;i<boxSlate.length;i++)if(pending.includes(boxSlate[i])){
      try{
       const verified=parseLegitBox(html,boxSlate[i],url,boxSlate);
       if(verified!==boxSlate[i]){boxSlate[i]=verified;records=boxSlate;matched++;}
       break;
      }catch{/* Another date/opponent or inconsistent data is never imported. */}
     }
    }
    report('legitgm',matched?'ok':'pending',matched?null:'no verified current matchup/player statistics found',matched);
   }catch(error){report('legitgm','error',error.message);}
  }
  // A targeted probe or an unavailable fixture feed is not an
  // authoritative replacement for its previously announced schedule.
  const failedFeed=nikeUnavailable&&records?.some(row=>!row.bootstrap);
  if((postgameOnly||failedFeed)&&records?.length&&old){
   const missing=old.games.filter(g=>(postgameOnly||g.sourceUrl===NIKE_FIXTURES)&&
    g.state==='pre'&&!records.some(r=>same(r,g)||
    r.date===g.date&&r.schoolId===g.schoolId&&r.opponentSchoolId&&r.opponentSchoolId===g.opponentSchoolId));
   records=[...records,...missing];
   // A rebuilt seed shares its ID with the verified Nike fixture. Preserve
   // the enrichment, but leave seed-only fallback and expiry to publishSchool.
   if(records.some(row=>!row.bootstrap)){
    const nike=new Map(old.games.filter(g=>g.state==='pre'&&g.sourceUrl===NIKE_FIXTURES&&
     g.sourceNativeId?.startsWith('nike-')).map(g=>[g.id,g]));
    records=records.map(row=>row.bootstrap&&nike.get(row.id)?.schoolId===row.schoolId?nike.get(row.id):row);
   }
  }
  // A newly discovered game may already be over on the very first full run.
  if(!postgameOnly&&records?.length){
   const fresh=dueSchools({schools:[{schoolId,games:records}]},now).get(schoolId);
   if(fresh)mediaDue.set(schoolId,new Set([...(mediaDue.get(schoolId)||[]),...fresh]));
  }
  // Media may only supplement an already known exact fixture. A single cached
  // listing is shared across every due school; only followed articles are read.
  // A verified box or DNP in this very run closes the fallback path.
  if(mediaDue.has(schoolId)){
   const needed=new Set(mediaDue.get(schoolId));
   for(const row of records||[])if(needed.has(checkKey(row))&&!stillNeedsData(row,plan.saved))needed.delete(checkKey(row));
   mediaDue.set(schoolId,needed);
  }
  if(mediaDue.get(schoolId)?.size){
   try{
    const baseRecords=records?.length?records:old?.games;
    if(baseRecords?.length){
     const members=HIGH_SCHOOL_PLAYERS.filter(p=>p.schoolId===schoolId);
     const names=members.flatMap(p=>[p.name,p.englishName,...(p.aliases||[])]);
     const mediaTargets=baseRecords.filter(r=>mediaDue.get(schoolId).has(checkKey(r)));
     const knownDates=new Set(mediaTargets.filter(r=>r.localTime).map(r=>gameTime(r).dateKey));
     const dates=new Set([...knownDates,...mediaTargets.filter(r=>!r.localTime).map(r=>dailyFinalDay(r)).filter(Boolean)]);
     const feeds=[LISTING,...HUPU_LISTINGS];
     // The longer index is shared by the twice-daily full runs only.
     if(!postgameOnly&&knownDates.size)feeds.push(ZHIBO_ARCHIVE);
     if(baseRecords.some(r=>r.id.includes('iolani')&&mediaDue.get(schoolId).has(checkKey(r)))||
       !postgameOnly&&[...dates].some(date=>date<today))feeds.push(dailyPage);
     const listings=await Promise.allSettled(feeds.map(async listing=>({listing,
      links:parseMediaListing(await read(listing),names,listing,dates)})));
     const hupuLinks=[],zhiboLinks=[];
     for(const [index,result] of listings.entries()){
      const zhibo=feeds[index]===LISTING||feeds[index]===ZHIBO_ARCHIVE;
      const source=zhibo?'zhibo8-listing':'hupu-listing';
      if(result.status==='rejected'){report(source,'error',result.reason.message);continue;}
      const links=zhibo?zhiboLinks:hupuLinks;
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
       const evidence=parseMediaPage(await read(link.url),link.url,names);
       const inspection=evidence?inspectMediaResult(evidence,baseRecords,now):{result:null,reason:'article_parse_failed'};
       if(!inspection.result){
        const {reason,candidate,storedScore,reportedScore}=inspection;
        sources.push({schoolId,source:'media-article',status:'warning',reason,sourceUrl:link.url,
         ...(candidate?{gameId:candidate.id,storedScore,reportedScore,candidate:{players:candidate.players.map(p=>({playerId:p.playerId,stats:p.stats}))}}:{})});
        continue;
       }
       const candidate=inspection.result;
       if(baseRecords.includes(candidate)||!mediaDue.get(schoolId).has(checkKey(candidate)))continue;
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
  // Retain reviewed sections after the short rolling indexes expire.
  // Replay against the entire slate so a doubleheader is never disambiguated by ID alone.
  if((!onlyStats||statsRead)&&records?.some(g=>tournamentReports.has(g.id))){
   records=records.map(row=>{
    const article=tournamentReports.get(row.id);
    if(!article||row.state!=='post'||row.players?.length)return row;
    if(row.id.startsWith('tarkanian-')?!organizerFor(row):row.sourceUrl!==iolaniUrl)return row;
    const {result}=inspectMediaResult(article,records,now);
    return result?.id===row.id?result:row;
   });
  }
  const success=onlyStats||isPalos?statsRead:!!records?.length;
  // A media update can legitimately refresh fetchedAt, even if neither
  // NEPrep page was read. Such an update cannot withdraw upcoming games.
  if(accessed.has(schoolId))schoolChecks[schoolId]={attemptedAt:now.toISOString(),status:success?'ok':'source_error',
   ...(schoolId==='notre-dame-prep-ny'&&!completePrep&&success?{partialSchedule:true}:{})};
  // Report a real check separately from the last verified publication.
  if(onlyStats&&JSON.stringify(records)===JSON.stringify(old.games))records=null;
  try{
   const entry=publishSchool(old,records?.length?{schoolId,games:records}:null,now,(row,message)=>
    sources.push({schoolId,source:'publication',status:'warning',reason:'source_conflict',gameId:row.id,message}));
   if(entry)schools.push(entry);
  }catch(error){report('publication','error',error.message);const entry=publishSchool(old,null,now);if(entry)schools.push(entry);}
  for(const record of old?.games||[])if(accessed.has(schoolId)&&due.get(schoolId)?.has(checkKey(record))){
   // Both schools may carry the same canonical game. Charge this round
   // against the previous publication once, irrespective of school order.
   const g=normalizeRecord(record),key=checkKey(record),last=previous?.postgameChecks?.[key];
   postgameChecks[key]={startsAt:g.startsAt,sourceDate:record.date,lastCheckedAt:now.toISOString(),
    attempts:Math.min((last?.startsAt===g.startsAt&&last.sourceDate===record.date?last.attempts||0:0)+1,100)};
  }
 }
 if(postgameOnly)schools.sort((a,b)=>roster.indexOf(a.schoolId)-roster.indexOf(b.schoolId));
 if(postgameOnly&&iolaniBracket)shareIolaniFinals(iolaniBracket,schools,selected,schoolChecks,sources,now);
 reconcileNotreDameChecks(schools,postgameChecks,now,previous);
 reconcileReviewedChecks(schools,postgameChecks,now,previous);
 for(const [key,check]of Object.entries(postgameChecks))
  if(!Object.hasOwn(TRACKED_SCHOOLS,key.split(':')[0])||now.getTime()-Date.parse(check.lastCheckedAt)>8*86400000)delete postgameChecks[key];
 const result={schemaVersion:1,league:LEAGUE,season:SEASON,generatedAt:now.toISOString(),schools,sources,postgameChecks,schoolChecks};
 if(Object.keys(sourceBackoff).length)result.sourceBackoff=sourceBackoff;
 if(Object.keys(reviews.boxReviews).length)result.boxReviews=reviews.boxReviews;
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
 const snapshot=await collect({previous,postgameOnly:process.argv.includes('--postgame'),schoolIds,
  supplements:supplementSettings(process.env),
  palosGamebookApproved:process.env.PALOS_VERDES_GAMEBOOK_APPROVED==='true',
  palosMaxPrepsApproved:process.env.PALOS_VERDES_MAXPREPS_APPROVED==='true'});
 if(snapshot===previous){console.log('No high school postgame checks due; no source requests or publication.');return;}
 console.log(JSON.stringify({sources:snapshot.sources},null,2));
 await publishSnapshot(snapshot,{allowCheckpoints:process.argv.includes('--postgame')});
 console.log(JSON.stringify({schools:snapshot.schools.map(s=>({schoolId:s.schoolId,games:s.games.length,fetchedAt:s.fetchedAt})),sources:snapshot.sources},null,2));
 if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,
  snapshot.schools.map(s=>`${s.schoolId}: ${s.games.length} games; source checked ${s.fetchedAt}`).join('\n\n'));
}
module.exports={collect,publishSchool,publishSnapshot,dueSchools,supplementSettings};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
