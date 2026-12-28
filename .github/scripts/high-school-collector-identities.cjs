'use strict';

const { normalizeRecord, BALLFROG_URL } = require('./high-school-lib/high-school-records');
const { NIKE_FIXTURES, NIKE_BOX_PREFIX } = require('./high-school-lib/high-school-nike');
const { schoolUrl } = require('./high-school-lib/high-school-supplements');
const { DUPLICATES } = require('./high-school-lib/high-school-reviewed-identities');
const {cnhoops:manual,'cnhoops-collectors':archive} = require('./high-school-collector-evidence.json');

// Reviewed for these squads and dates only. The Nov 23 Iowa box once used
// the same storage key that MaxPreps subsequently assigned to Nov 24.
const veritas = 'veritas-national';
const iowa = 'nike-e881ad10-6303-5fab-a532-259bc7ccce7c';
const faith = 'nike-85116f58-fd57-5326-81ec-7a3b3f3d2050';
const cliff = 'mp-3099d503-8efc-49eb-83ce-19d39d1db51d';
const cliffUrl = 'https://www.maxpreps.com/inter-state/basketball/game/oak-cliff-faith-family-academy-dallas-tx-vs-veritas-academy-ontario-ca/11-24-2026/?c=' + cliff.slice(3);
const { keepSourceId:ballfrog, duplicateSourceId:baylor } = DUPLICATES.find(pair =>
  pair.opponent==='Baylor' && pair.date==='2026-11-20');
const baylorUrl = 'https://www.maxpreps.com/tn/basketball/game/baylor-chattanooga-vs-providence-christian-academy-murfreesboro/11-20-2026/?c=' + baylor.slice(3);
const { keepSourceId:peddie, duplicateSourceId:placeholder } = DUPLICATES.find(pair =>
  pair.opponent==='Peddie School (NJ)' && pair.date==='2026-11-20');
const prepUrl = 'https://www.neprepbasketball.net/team/272487/';
const prince = 'mp-ab62d5da-f0ab-4d63-b588-42cd53312d0a';
const princeUrl = 'https://www.maxpreps.com/inter-state/basketball/game/cia-bella-vista-eybl-phoenix-az-vs-prince-georges-christian-academy-landover-md/1-18-2027/?c=' + prince.slice(3);
const protectedIds = new Set([iowa,faith,cliff,baylor,ballfrog,peddie,placeholder,prince]);
const reviewedId = row => protectedIds.has(row.id);
const exact = (row,schoolId,date) => row.schoolId===schoolId && row.date===date && row.season===2027 &&
  !row.scheduleStatus && !row.opponentSchoolId && !row.bootstrap;
const final = (row,score,other) => row.state==='post' && row.schoolScore===score && row.opponentScore===other;
const noStats = row => !row.players?.length && !row.evidence;

function nikeFinal(row,id) {
  if (!exact(row,veritas,id===iowa?'2026-11-23':'2026-11-24') || row.sourceNativeId!==id ||
      (row.id!==id && row.id!==cliff) || row.venue!=='unknown' || row.timeZone!=='America/Denver' ||
      (row.location && row.location!=='Pleasant Grove High School, Pleasant Grove, UT') ||
      !(row.sourceUrl===NIKE_BOX_PREFIX+id.slice(5) || row.sourceUrl===NIKE_FIXTURES && noStats(row))) return false;
  return id===iowa ? row.opponent==='Iowa United' && row.localTime==='13:00' && final(row,80,50) :
    (row.opponent==='Faith Family'||row.opponent==='OCFFA') && row.localTime==='14:00' && final(row,60,55);
}

// Normalize a legacy storage key before the Nike matcher builds its Map.
// A MaxPreps-only row is never allowed to supply a Nike native ID.
function nikeIdentity(row) {
  if (row.schoolId!==veritas || row.id!==cliff && row.id!==faith) return row;
  if (nikeFinal(row,iowa)) return {...row,id:iowa};
  if (nikeFinal(row,faith) && (row.id!==faith || row.opponent!=='Faith Family'))
    return {...row,id:faith,opponent:'Faith Family'};
  return row;
}

function nikeDue(checks,old) {
  if (!checks || old?.schoolId!==veritas || !checks.has(veritas+':'+cliff)) return checks;
  const legacy=old.games.find(row=>row.id===cliff);
  const id=legacy && nikeIdentity(legacy).id;
  if (!id || id===cliff) return checks;
  const native=new Set(checks);
  native.delete(veritas+':'+cliff);
  native.add(veritas+':'+id);
  return native;
}

const cliffCopy = row => exact(row,veritas,'2026-11-24') && row.id===cliff &&
  row.opponent==='OCFFA' && row.sourceUrl===cliffUrl && !row.sourceNativeId && row.venue==='unknown' &&
  (!row.localTime || row.localTime==='14:00' && row.timeZone==='America/Denver') &&
  !row.location && noStats(row) && final(row,60,55);
function baylorFinal(row) {
  if (!exact(row,'providence-tn-varsity','2026-11-20') || row.opponent!=='Baylor' || !final(row,44,60) ||
      row.timeZone!=='America/Chicago' || row.localTime!=='18:00' || !['unknown','home'].includes(row.venue) ||
      row.location && row.location!=='Murfreesboro, TN') return false;
  if (row.sourceUrl===BALLFROG_URL) return !row.sourceNativeId;
  return row.sourceUrl===baylorUrl && (!row.sourceNativeId || row.sourceNativeId===baylor);
}
function peddieMatch(row) {
  if (!exact(row,'notre-dame-prep-ny','2026-11-20') || row.sourceNativeId!==row.id ||
      row.opponent!=='Peddie School (NJ)' || row.location!=='Mercersburg' ||
      row.venue!=='neutral' || row.timeZone!=='America/New_York') return false;
  return row.id===placeholder ? row.state==='pre' && row.sourceUrl===prepUrl+'schedule' &&
    !row.localTime && noStats(row) && row.schoolScore==null && row.opponentScore==null :
    row.sourceUrl===prepUrl+'games' && row.localTime==='19:30' && final(row,65,70);
}
const princeMatch = row => exact(row,'bella-vista','2027-01-18') &&
  row.opponent==='Prince George’s Christian Academy' && row.venue==='neutral' &&
  row.timeZone==='America/New_York' && !row.sourceNativeId && row.state==='pre' &&
  (row.sourceUrl===princeUrl || row.sourceUrl===schoolUrl);

// These are verbatim, dated excerpts. They cannot create a fixture, clear
// a cancellation, replace an existing line, or act as a successful fetch.
function reviewedEvidence(file,now,valid) {
  if (!(now.getTime()>=Date.parse(file.publishedAt))) return;
  const matches=file.games.filter(valid);
  if (matches.length!==1) return;
  try { normalizeRecord(matches[0]); } catch { return; }
  return matches[0];
}

// Prefer a verified superset, never transfer a line to a different URL
// without its evidence or treat a missing field as zero.
function containsLines(a,b) {
  return (b.players||[]).every(line=>{
    const player=a.players?.find(p=>p.playerId===line.playerId);
    return player && (line.dnp ? player.dnp && player.reason===line.reason :
      player.stats && Object.entries(line.stats||{}).every(([k,v])=>String(player.stats[k])===String(v)));
  });
}

function reconcileReviewed(previous,current,now,onConflict) {
  const school = current.schoolId;
  let past = previous?.games || [], fresh = current.games;
  if (school===veritas) {
    past=past.map(nikeIdentity);
    fresh=fresh.map(nikeIdentity);
  }
  function resolve(ids, date, valid, choose) {
    const matches = row => ids.includes(row.id);
    const old=past.filter(matches), incoming=fresh.filter(matches), rows=[...old,...incoming];
    if (!rows.length) return;
    const conflict = reason => {
      const row=incoming.find(g=>!valid(g))||incoming[0]||old[0];
      if (!onConflict) throw Error(reason);
      onConflict(row,reason+' ['+rows.map(g=>g.id+' '+g.date+' '+g.opponent+' '+
        (g.state==='post'?g.schoolScore+'-'+g.opponentScore:g.state)).join(', ')+']');
      // Reject a contradictory replacement of the same stable key. Keep
      // distinct IDs separate if the crosswalk has not been established.
      fresh=fresh.map(g=>matches(g) ? old.find(prior=>prior.id===g.id)||g : g);
      // A different replacement number cannot by itself retract a scheduled game.
      for (const g of old) if (g.id===placeholder && !fresh.some(row=>row.id===g.id)) fresh=[...fresh,g];
    };
    if (!rows.every(valid) || [...past,...fresh].some(g=>g.date===date && !matches(g) &&
        (g.schoolId===school || g.opponentSchoolId===school)))
      return conflict('reviewed fixture identity, score or doubleheader conflict: '+date);
    const selected=choose(rows,old,incoming);
    if (!selected && rows.some(row=>row.players?.length)) return conflict('reviewed player statistics conflict: '+date);
    if (!selected) return conflict('reviewed fixture evidence conflict: '+date);
    if (!rows.every(row=>containsLines(selected,row))) return conflict('reviewed player statistics conflict: '+date);
    try { rows.forEach(normalizeRecord); normalizeRecord(selected); } catch { return conflict('invalid reviewed fixture: '+date); }
    const collapse = games => {
      const first=games.findIndex(matches);
      if (first===-1) return games;
      return games.flatMap((row,i)=>i===first?[selected]:matches(row)?[]:[row]);
    };
    past=collapse(past);
    fresh=collapse(fresh);
  }
  if (school===veritas) {
    for (const id of [iowa,faith]) {
      const ids=id===iowa?[iowa]:[faith,cliff];
      const rows=[...past,...fresh].filter(g=>ids.includes(g.id));
      if (!rows.some(row=>row.id===id)) {
        if (id===faith && rows.some(cliffCopy))
          onConflict?.(rows.find(cliffCopy),'OCFFA record has no confirmed Nike counterpart on 2026-11-24');
        continue;
      }
      resolve(ids,id===iowa?'2026-11-23':'2026-11-24',row=>nikeFinal(row,id)||id===faith&&cliffCopy(row),
        (group,old,incoming)=>{
          const best=group.findLast(g=>g.id===id && group.every(row=>containsLines(g,row)));
          if (id!==iowa || !incoming.length || !best || !noStats(best)) return best;
          const box=reviewedEvidence(manual,now,g=>nikeFinal(g,iowa)&&g.id===cliff&&g.players?.length===1);
          return box ? nikeIdentity(structuredClone(box)) : best;
        });
    }
  } else if (school==='providence-tn-varsity') {
    const rows=[...past,...fresh].filter(g=>g.id===ballfrog||g.id===baylor);
    if (rows.some(baylorFinal)) resolve([baylor,ballfrog],'2026-11-20',baylorFinal,group=>{
      const valid=group.filter(g=>group.every(row=>containsLines(g,row)));
      const best=valid.find(g=>g.sourceUrl===BALLFROG_URL && g.venue==='home')||valid.at(-1);
      if (!best) return;
      // The school calendar can drop completed games. The same checks
      // apply to an already published final retained from the last run.
      const home=reviewedEvidence(archive,now,g=>g.id===ballfrog && g.sourceUrl===BALLFROG_URL &&
        g.venue==='home' && baylorFinal(g));
      return {...best,id:ballfrog,...(best.sourceUrl===baylorUrl?{sourceNativeId:baylor}:{}),
        ...(home?{venue:home.venue,location:best.location||normalizeRecord(home).home.location}:{})};
    });
  } else if (school==='notre-dame-prep-ny') {
    const rows=[...past,...fresh];
    if (rows.some(g=>g.id===placeholder) && rows.some(g=>g.id===peddie))
      resolve([placeholder,peddie],'2026-11-20',peddieMatch,group=>group.findLast(g=>g.id===peddie &&
        group.every(row=>containsLines(g,row))));
  } else if (school==='bella-vista') {
    const saved=past.find(g=>g.id===prince);
    const next=fresh.find(g=>g.id===prince);
    // After enrichment this record carries the original MaxPreps evidence
    // URL. A rolling school schedule only retains its own URLs. Carry this
    // verified pregame forward until tipoff, never across a replacement.
    if (saved && !next && princeMatch(saved) && saved.sourceUrl===princeUrl &&
        saved.localTime==='10:45' && saved.location==='West Virginia' &&
        now<new Date('2027-01-18T15:45:00Z') && past.filter(g=>g.id===prince).length===1 &&
        !fresh.some(g=>g.date===saved.date || g.opponent===saved.opponent)) {
      fresh=[...fresh,saved];
    }
    if (next && next.state==='pre' && !next.scheduleStatus && (saved && princeMatch(saved)||princeMatch(next)))
      resolve([prince],'2027-01-18',princeMatch,()=>{
        if (saved?.localTime && next.localTime && saved.localTime!==next.localTime) return;
        if (saved?.location && next.location && saved.location!==next.location) return;
        const kept={...next,...(!next.localTime && saved?.localTime?{localTime:saved.localTime}:{}),
          ...(!next.location && saved?.location?{location:saved.location}:{})};
        if (kept.localTime && kept.location) return saved?.sourceUrl===princeUrl && !next.localTime &&
          !next.location ? saved : kept;
        const prior=reviewedEvidence(manual,now,g=>g.id===prince && princeMatch(g) && g.sourceUrl===princeUrl);
        if (!prior || kept.localTime && kept.localTime!==prior.localTime ||
            kept.location && kept.location!==prior.location) return kept;
        return {...prior};
      });
  }
  return { previous:previous && {...previous,games:past}, current:{...current,games:fresh} };
}

// Keep one deadline for a confirmed merger. A guessed tipoff from a
// date-only schedule is never inherited by a newly timed final.
function reconcileReviewedChecks(schools,checks,now,previous) {
  const at=now.toISOString();
  for (const entry of schools) {
    if (entry.fetchedAt!==at || previous?.schools?.includes(entry)) continue;
    const prior=previous?.schools?.find(e=>e.schoolId===entry.schoolId);
    for (const row of prior?.games||[]) {
      const key=row.schoolId+':'+row.id;
      if (!checks[key] || !reviewedId(row) || entry.games.some(g=>g.id===row.id)) continue;
      const next=entry.games.find(g=>row.date===g.date && (
        row.id===cliff && (cliffCopy(row)||nikeFinal(row,faith)) && nikeFinal(g,faith) ||
        row.id===cliff && nikeFinal(row,iowa) && nikeFinal(g,iowa) ||
        row.id===baylor && g.id===ballfrog && baylorFinal(row) && baylorFinal(g) ||
        row.id===placeholder && g.id===peddie && peddieMatch(row) && peddieMatch(g)));
      if (!next) continue;
      const dest=next.schoolId+':'+next.id, startsAt=normalizeRecord(next).startsAt;
      const check=checks[key];
      if (check.sourceDate===next.date && (check.startsAt===startsAt || check.lastCheckedAt===at) &&
          (!checks[dest] || checks[dest].lastCheckedAt<check.lastCheckedAt)) {
        checks[dest]={...check,startsAt};
      }
      delete checks[key];
    }
  }
}

module.exports={reconcileReviewed,reconcileReviewedChecks,nikeIdentity,nikeDue,reviewedId};
