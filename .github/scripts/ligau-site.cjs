'use strict';

// Use only data loaded by the public team page and its match links. The
// browser owns the whole session. There is no direct data endpoint client.
const team=1009930, player=2892690, season='2026-27';
const site='https://ligau.com';
const dataOrigin='https://ebthophzalnwztjbujaq.supabase.co';
const minute=60000, day=1440*minute;
const cutoff=Date.parse('2027-06-30T22:00:00Z');
const match='match_id competition_id competition season ';
const fields={
  schedule:match+'fecha team1_id team2_id team1_short_name team2_short_name local_points visitor_points status_code game_time aplazado is_playoff',
  stats:'player_id season id_equipo_temporada played_matches pts_per_game reb_per_game asis_per_game secs_per_game',
  box:match+'id id_equipo local no name inn min minFormatted pts reb ro rd assist st bs to pf pllss fgm fga p2m p2a p3m p3a p1m p1a',
  quarters:match+'quarter local_points visitor_points',
  plays:match+'num action text time quarter team idTeam idPlayer scoreA scoreB deleted logParam4 logParam6 Position',
};
const resources={
  schedule:'all_matches_data_lf_endesa',stats:'plantilla_tarjetas_view_lf_endesa',
  box:'all_players_boxscores_lf_endesa',quarters:'quarter_data_lf_endesa',plays:'pbp_player_name_ligau_view',
};
const limits={schedule:128,stats:1,box:40,quarters:20,plays:999};

function project(kind,data,id) {
  const keys=fields[kind].split(' ');
  const rows=data.filter(r=>{
    if (r?.season!==season) return false;
    if (kind==='stats') return Number(r.player_id)===player && Number(r.id_equipo_temporada)===team;
    if (r.competition_id!==155 || r.competition!=='LIGA U') return false;
    return kind==='schedule'
      ? r.is_playoff===false && r.fecha*1000<=cutoff && [Number(r.team1_id),Number(r.team2_id)].includes(team)
      : Number(r.match_id)===Number(id);
  });
  if (rows.length>limits[kind]) throw Error('Liga U '+kind+' overflow');
  return rows.map(row=>Object.fromEntries(keys.map(k=>{
    const value=row[k];
    if (value!==null && !['boolean','number','string'].includes(typeof value)) throw Error('Invalid Liga U '+kind);
    return [k,value];
  })));
}

function final(row) {
  return row?.status_code===3 && row.game_time==='FINAL' && !row.aplazado;
}

function teamData(data,prior) {
  const schedule=project('schedule',data.schedule).sort((a,b)=>a.fecha-b.fecha || a.match_id-b.match_id);
  const stats=project('stats',data.stats);
  const seen=new Set();
  for (const g of schedule) {
    if (!/^[1-9]\d{0,14}$/.test(g.match_id) || seen.has(String(g.match_id)) ||
        !Number.isSafeInteger(g.fecha) || g.fecha<=0 || g.team1_id===g.team2_id ||
        ![1,2,3].includes(g.status_code) || (g.status_code===3)!==(g.game_time==='FINAL') ||
        (g.status_code===3 && (!final(g) || g.local_points===g.visitor_points ||
          ![g.local_points,g.visitor_points].every(x=>Number.isSafeInteger(x) && x>=0 && x<=999)))) {
      throw Error('Invalid Liga U schedule');
    }
    seen.add(String(g.match_id));
  }
  // An incomplete public calendar must not erase a previously verified final.
  if (!schedule.length || prior?.schedule.some(old=>final(old) && !schedule.some(g=>
    String(g.match_id)===String(old.match_id) && final(g) && g.team1_id===old.team1_id && g.team2_id===old.team2_id))) {
    throw Error('Incomplete Liga U schedule');
  }
  const s=stats[0];
  if (!s || !Number.isSafeInteger(s.played_matches) || s.played_matches<0 || s.played_matches>128 ||
      ![s.pts_per_game,s.reb_per_game,s.asis_per_game,s.secs_per_game].every(x=>
        (Number.isFinite(x) && x>=0) || (!s.played_matches && x===null))) throw Error('Missing Liga U player stats');
  return {schedule,stats};
}

function playerRow(box) {
  return box.find(r=>Number(r.id)===player && Number(r.id_equipo)===team);
}

function played(box) {
  const r=playerRow(box);
  return r && [r.inn,r.min,r.pts,r.reb,r.ro,r.rd,r.assist,r.st,r.bs,r.to,r.pf,r.fga,r.p1a,r.pllss]
    .some(v=>v!==0 && v!=null);
}

// Listen for the full rows used by the visible page. The same page may also
// render abbreviated calendars or other seasons. Never log browser URLs.
function observe(page,kind,id) {
  let rows=[];
  return page.waitForResponse(async response=>{
    const url=new URL(response.url());
    if (!response.ok() || url.origin!==dataOrigin || url.pathname!=='/rest/v1/'+resources[kind]) return false;
    const data=await response.json().catch(()=>null);
    if (!Array.isArray(data) || !data.length) return false;
    rows=project(kind,data,id);
    return rows.length>0;
  },{timeout:20000}).then(()=>rows,()=>[]);
}

async function clickTab(page,label) {
  const decline=page.getByText('RECHAZAR TODO',{exact:true}).first();
  if (await decline.isVisible()) await decline.click({timeout:2500});
  await page.locator('button:visible').filter({hasText:label}).last().click({timeout:5000});
}

async function openSite() {
  const { chromium }=require('playwright-core');
  const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true});
  try {
    const context=await browser.newContext({locale:'es-ES',timezoneId:'Europe/Madrid',serviceWorkers:'block'});
    await context.route('**/*',route=>{
      const req=route.request();
      const allowed=[site,'https://www.ligau.com',dataOrigin].includes(new URL(req.url()).origin);
      return !allowed || ['image','font','media'].includes(req.resourceType()) ? route.abort() : route.continue();
    });
    const roster=await context.newPage();
    let matchesOpen=false;
    return {
      async team() {
        const schedule=observe(roster,'schedule'), stats=observe(roster,'stats');
        // The season selector takes the START year only.
        await roster.goto(site+'/equipo/'+team+'?season=2026',{waitUntil:'domcontentloaded',timeout:25000});
        return {schedule:await schedule,stats:await stats};
      },
      async game(g) {
        if (!matchesOpen) {
          await clickTab(roster,/^Partidos$/);
          matchesOpen=true;
        }
        const id=g.match_id;
        const href=await roster.locator('a[href^="/partido/'+id+'-"]').first().getAttribute('href',{timeout:4000});
        if (!href?.startsWith('/partido/'+id+'-') || !/^\/partido\/\d+-[a-z0-9-]+$/.test(href)) {
          throw Error('Missing Liga U link');
        }
        const page=await context.newPage();
        try {
          const box=observe(page,'box',id), quarters=observe(page,'quarters',id);
          await page.goto(site+href,{waitUntil:'domcontentloaded',timeout:25000});
          const result={box:await box,quarters:await quarters};
          if (played(result.box)) {
            const plays=observe(page,'plays',id);
            try {
              await clickTab(page,/Jugada a Jugada/i);
              result.plays=await plays;
            } catch { /* Keep a valid box when the optional tab is unavailable. */ }
          }
          return result;
        } finally { await page.close(); }
      },
      close:()=>browser.close(),
    };
  } catch {
    await browser.close();
    throw Error('Liga U browser unavailable');
  }
}

function reviewDue(g,last,now) {
  const at=Date.parse(last?.review?.nextAt);
  // A deferred first look (including a correction to an old final) is
  // distinct from the time-limited series of follow-up checks.
  return Number.isFinite(at) && ((!last.checkedAt && now<=cutoff) || now<g.fecha*1000+7*day) ? at : Infinity;
}

function nextDue(prior,now=Date.now()) {
  if (!prior) return now<=cutoff?0:Infinity;
  if (now>=cutoff+7*day) return Infinity;
  const at=Date.parse(prior.capturedAt);
  if (!Number.isFinite(at)) throw Error('Invalid Liga U capture time');
  // Fixed 10:00 / 22:00 UTC, even when an extra match check ran in between.
  const cycle=12*60*minute, offset=10*60*minute;
  let due=(Math.floor((at-offset)/cycle)+1)*cycle+offset;
  if (now>cutoff || due>cutoff) due=Infinity;
  for (const g of prior.schedule) {
    const tip=g.fecha*1000;
    if (tip>cutoff || (now>cutoff && now>=tip+7*day)) continue;
    if (final(g)) {
      due=Math.min(due,reviewDue(g,prior.details?.[g.match_id],now));
    } else if (!g.aplazado) {
      for (const delay of [150,210]) if (tip+delay*minute>at) due=Math.min(due,tip+delay*minute);
    }
  }
  return due;
}

function confirmed(g,box,quarters) {
  if (quarters.length<4 || new Set(box.map(r=>String(r.id))).size!==box.length) return false;
  return [true,false].every(home=>{
    const rows=box.filter(r=>r.local===home && r.id_equipo===(home?g.team1_id:g.team2_id));
    const sum=k=>rows.reduce((n,r)=>n+r[k],0);
    const key=home?'local_points':'visitor_points';
    return sum('inn')===5 && sum('pts')===g[key] && sum('min')===5*(2400+300*(quarters.length-4)) &&
      quarters.reduce((n,r)=>n+r[key],0)===g[key];
  });
}

async function detail(site,g,prior,changed,now) {
  const previous=changed?null:prior;
  let box=previous?.box||[], quarters=previous?.quarters||[], plays=previous?.plays;
  let complete=false;
  try {
    const raw=await site.game(g);
    const b=project('box',raw.box,g.match_id), q=project('quarters',raw.quarters,g.match_id);
    if (confirmed(g,b,q) && (!playerRow(box) || playerRow(b))) {
      box=b;
      quarters=q;
      // An explicit zero-minute DNP is complete. Absence from the roster
      // has no play log to fetch but still needs the extended review window.
      if (!played(box)) {
        plays=undefined;
        complete=!!playerRow(box);
      } else {
        const events=project('plays',raw.plays||[],g.match_id);
        if (events.length) {
          plays=events;
          complete=true;
        }
      }
    }
  } catch { /* A transient detail failure consumes one check, never a new retry loop. */ }
  const count=Math.min(6,(prior?.review?.count||0)+(prior?.checkedAt && !changed?1:0));
  const delay=[15,120][count]??1440;
  const next=now+delay*minute;
  const nextAt=count<(complete?3:6) && next<g.fecha*1000+7*day ? new Date(next).toISOString() : null;
  return {box,quarters,...(plays?.length?{plays}:{}),checkedAt:new Date(now).toISOString(),review:{count,nextAt}};
}

async function collect({prior,now=Date.now(),open=openSite,verify=false}={}) {
  const due=nextDue(prior,now);
  if (!Number.isFinite(due) || (!verify && due>now)) return prior;
  const site=await open();
  try {
    const {schedule,stats}=teamData(await site.team(),prior);
    const result={format:1,capturedAt:new Date(now).toISOString(),schedule,stats,details:{}};
    // The initial snapshot is a baseline. Its finals have already been
    // imported from the verified archive. Missing historical detail is normal.
    if (!prior) return result;
    const work=[];
    for (const g of schedule.filter(final)) {
      const old=prior.schedule.find(r=>String(r.match_id)===String(g.match_id));
      const changed=!final(old) || old.local_points!==g.local_points || old.visitor_points!==g.visitor_points;
      const last=prior.details?.[g.match_id];
      if (changed || reviewDue(g,last,now)<=now) {
        work.push({g,last,changed});
      } else if (last) result.details[g.match_id]=last;
    }
    work.sort((a,b)=>Number(b.changed)-Number(a.changed) ||
      Number(!!a.last?.checkedAt)-Number(!!b.last?.checkedAt) || b.g.fecha-a.g.fecha);
    for (const [i,{g,last,changed}] of work.entries()) {
      if (i<3) result.details[g.match_id]=await detail(site,g,last,changed,now);
      else {
        const nextAt=new Date(now+15*minute).toISOString();
        result.details[g.match_id]=changed
          ? {box:[],quarters:[],checkedAt:null,review:{count:last?.review?.count||0,nextAt}}
          : {...last,review:{...last.review,nextAt}};
      }
    }
    return result;
  } finally { await site.close(); }
}

module.exports={collect,nextDue};
