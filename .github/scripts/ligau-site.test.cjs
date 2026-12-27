'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {collect,nextDue}=require('./ligau-site.cjs');
const {shouldRun}=require('./ligau-run.cjs');

const minute=60000, hour=60*minute;
const at=Date.parse('2026-12-28T10:00:00Z');
const stats=[{player_id:2892690,id_equipo_temporada:1009930,season:'2026-27',played_matches:1,
  pts_per_game:2,reb_per_game:2,asis_per_game:0,secs_per_game:563}];
const common={competition:'LIGA U',competition_id:155,season:'2026-27'};
function fixture(id,tip=at-3*hour) {
  return {...common,match_id:id,fecha:tip/1000,team1_id:1009930,team2_id:1009080,
    team1_short_name:'UCAM MURCIA CAR',team2_short_name:'BILBAO',local_points:80,visitor_points:72,
    status_code:3,game_time:'FINAL',aplazado:null,is_playoff:false};
}
const historical=fixture(1,at-30*24*hour);
function snapshot(schedule=[historical],now=at-1) {
  return {format:1,capturedAt:new Date(now).toISOString(),schedule,stats,details:{}};
}
function game(g,wu=false) {
  const base={...common,match_id:g.match_id,ignored:'excluded'};
  const box=Array.from({length:10},(_,i)=>({
    ...base,id:wu && !i?2892690:i+1,id_equipo:i<5?g.team1_id:g.team2_id,local:i<5,no:i+1,name:'Player '+i,
    inn:1,min:2400,minFormatted:'40:00',pts:i===0?g.local_points:i===5?g.visitor_points:0,
    reb:0,ro:0,rd:0,assist:0,st:0,bs:0,to:0,pf:0,pllss:0,fgm:0,fga:0,p2m:0,p2a:0,p3m:0,p3a:0,p1m:0,p1a:0,
  }));
  const quarters=[1,2,3,4].map(quarter=>({...base,quarter,local_points:quarter===4?g.local_points-60:20,visitor_points:18}));
  const plays=[{...base,num:1,action:'period',text:'Q1',time:'10:00',quarter:1,team:null,idTeam:null,
    idPlayer:null,scoreA:null,scoreB:null,deleted:null,logParam4:'',logParam6:'',Position:'',player_photo:'excluded'}];
  return {box,quarters,plays};
}
function mock(schedule,read=game,roster=stats) {
  const calls=[];
  const open=async()=>({
    team(){ calls.push('team'); return {schedule,stats:roster}; },
    game(g){ calls.push(g.match_id); return read(g); },
    close(){ calls.push('close'); },
  });
  return {calls,open};
}

test('first snapshot projects just the registered season, team and player and does not revisit historical games',async()=>{
  const extra={...historical,match_id:2};
  const {open,calls}=mock([
    {...extra,competition_id:156},{...extra,is_playoff:true},{...extra,team1_id:777},
    {...extra,season:'2025-26'},{...historical,logo:'excluded'},
  ],game,[{...stats[0],ignored:'excluded'},{...stats[0],player_id:42},{...stats[0],id_equipo_temporada:99}]);
  assert.equal(nextDue(null,at),0);
  assert.deepEqual(await collect({open,now:at}),snapshot([historical],at));
  assert.deepEqual(calls,['team','close']);
});

test('10/22 UTC cycles, two tipoff checks and no browser before due, even after postponement',async()=>{
  const pending={...fixture(2,at-90*minute),status_code:1,game_time:null,local_points:null,visitor_points:null};
  const prior=snapshot([historical,pending],at);
  const {open,calls}=mock(prior.schedule);
  assert.equal(nextDue(prior,at),at+hour);
  assert.equal(await collect({open,prior,now:at+hour-1}),prior);
  assert.deepEqual(calls,[]);
  const first=await collect({open,prior,now:at+hour});
  assert.equal(nextDue(first,at+hour),at+2*hour);
  const second=await collect({open,prior:first,now:at+2*hour});
  assert.equal(nextDue(second,at+2*hour),at+12*hour);
  assert.equal(nextDue(snapshot([{...pending,aplazado:true}],at),at),at+12*hour);
  assert.equal(nextDue(snapshot([],at+12*hour),at+12*hour),at+24*hour);
  assert.deepEqual(calls,['team','close','team','close']);
});

test('only new finals and score corrections load a match, no extra plays without a tracked appearance',async()=>{
  const old={...historical,local_points:79};
  const schedule=[historical,fixture(2)];
  const {open,calls}=mock(schedule,g=>game(g,g.match_id===2));
  const first=await collect({open,prior:snapshot([old]),now:at});
  assert.deepEqual(calls,['team',2,1,'close']);
  assert.equal(first.details[1].review.nextAt,null);
  assert.equal(first.details[1].plays,undefined);
  assert.equal(first.details[2].plays.length,1);
  assert.equal(JSON.stringify(first).includes('excluded'),false);
  let prior=first,now=at;
  for (const [i,delay] of [15,120,1440].entries()) {
    const due=now+delay*minute;
    assert.equal(Date.parse(prior.details[2].review.nextAt),due);
    prior=await collect({open,prior,now:due});
    now=due;
    assert.equal(prior.details[2].review.count,i+1);
  }
  assert.equal(prior.details[2].review.nextAt,null);
  await collect({open,prior,now:now+24*hour});
  assert.equal(calls.filter(x=>x===2).length,4);
  assert.equal(calls.filter(x=>x===1).length,1);
});

test('missing box or timeline retries at most six times, never drops the last good rows',async()=>{
  const schedule=[historical,fixture(2)];
  let n=0;
  const {open,calls}=mock(schedule,g=>{
    if (++n===1) return game(g,true);
    if (n===2) return {...game(g,true),plays:[]};
    if (n===3) return {...game(g,true),quarters:[]};
    throw Error('page unavailable');
  });
  let prior=await collect({open,prior:snapshot(),now:at});
  const first=prior.details[2];
  let now=at;
  for (const [i,delay] of [15,120,1440,1440,1440,1440].entries()) {
    now+=delay*minute;
    assert.equal(Date.parse(prior.details[2].review.nextAt),now);
    prior=await collect({open,prior,now});
    assert.equal(prior.details[2].review.count,i+1);
    assert.deepEqual(prior.details[2].box,first.box);
    assert.deepEqual(prior.details[2].plays,first.plays);
  }
  assert.equal(prior.details[2].review.nextAt,null);
  await collect({open,prior,now:now+24*hour});
  assert.equal(calls.filter(x=>x===2).length,7);
});

test('a complete box arriving after three failures does not restart the review counter',async()=>{
  const schedule=[historical,fixture(2)];
  let n=0;
  const {open}=mock(schedule,g=>++n<4?{box:[],quarters:[]}:game(g,true));
  let prior=await collect({open,prior:snapshot(),now:at});
  for (let i=0;i<3;i++) prior=await collect({open,prior,now:Date.parse(prior.details[2].review.nextAt)});
  assert.equal(prior.details[2].box.length,10);
  assert.deepEqual(prior.details[2].review,{count:3,nextAt:null});
});

test('at most three details per run and overflow survives a new process',async()=>{
  const schedule=[historical,...[2,3,4,5].map(id=>fixture(id,at-(8-id)*hour))];
  const {open,calls}=mock(schedule);
  const prior=await collect({open,prior:snapshot(),now:at});
  assert.deepEqual(calls,['team',5,4,3,'close']);
  assert.equal(prior.details[2].checkedAt,null);
  const later=await collect({open,prior:JSON.parse(JSON.stringify(prior)),now:at+15*minute});
  assert.equal(later.details[2].box.length,10);
  assert.equal(later.details[2].review.count,0);
});

test('empty, truncated and ambiguous team data fail closed, with browser cleanup',async()=>{
  for (const [schedule,roster] of [[[],stats],[[fixture(2)],stats],[[historical,historical],stats],[[historical],[]]]) {
    const {open,calls}=mock(schedule,game,roster);
    await assert.rejects(collect({open,prior:snapshot(),now:at}),/Liga U/);
    assert.deepEqual(calls,['team','close']);
  }
});

test('an unlisted player gets six reviews, an explicit DNP gets three and neither retains plays',async()=>{
  const schedule=[historical,fixture(2),fixture(3)];
  const {open,calls}=mock(schedule,g=>{
    const result=game(g);
    if (g.match_id===3) result.box.push({...result.box[1],id:2892690,inn:0,min:0,minFormatted:'00:00'});
    return result;
  });
  let prior=await collect({open,prior:snapshot(),now:at});
  let now=at;
  for (const delay of [15,120,1440,1440,1440,1440]) {
    now+=delay*minute;
    prior=await collect({open,prior,now});
  }
  assert.deepEqual(prior.details[2].review,{count:6,nextAt:null});
  assert.deepEqual(prior.details[3].review,{count:3,nextAt:null});
  assert.equal(prior.details[2].plays,undefined);
  assert.equal(prior.details[3].plays,undefined);
  assert.equal(calls.filter(x=>x===2).length,7);
  assert.equal(calls.filter(x=>x===3).length,4);
  const corrected=mock([historical,{...schedule[1],local_points:81},schedule[2]]);
  const latest=await collect({open:corrected.open,prior,now:now+12*hour});
  assert.deepEqual(latest.details[2].review,{count:6,nextAt:null});
  assert.deepEqual(corrected.calls,['team',2,'close']);
});

test('a score correction deferred by the page limit keeps its counter on a failed first check',async()=>{
  const prior=snapshot([historical,fixture(2,at-7*hour)]);
  prior.details[2]={box:[],quarters:[],checkedAt:new Date(at-hour).toISOString(),review:{count:4,nextAt:null}};
  const schedule=[historical,{...prior.schedule[1],visitor_points:74},fixture(3),fixture(4),fixture(5)];
  const {open}=mock(schedule,g=>g.match_id===2?{}:game(g));
  const first=await collect({open,prior,now:at});
  assert.equal(first.details[2].review.count,4);
  assert.equal(first.details[2].checkedAt,null);
  const second=await collect({open,prior:first,now:at+15*minute});
  assert.equal(second.details[2].review.count,4);
  assert.ok(second.details[2].checkedAt);
});

test('runner checks the team once on explicit verification and bounds delayed retries',async()=>{
  const prior=snapshot(), cron='7,27,47 * * * *';
  const {open,calls}=mock([historical]);
  assert.equal(shouldRun(prior,at-1,cron),false);
  assert.equal(shouldRun(prior,at-1,'',true),true);
  await collect({prior,now:at-1,verify:true,open});
  assert.deepEqual(calls,['team','close']);
  assert.equal(shouldRun(prior,at+7*minute,cron),true);
  assert.equal(shouldRun(prior,at+47*minute,cron),false);
  assert.equal(shouldRun(prior,at+80*minute,'20 21,11 * * *'),true);
  assert.equal(shouldRun(prior,at+127*minute,cron),true);
  assert.equal(shouldRun(prior,Date.parse('2027-08-01T00:00Z'),'',true),false);
});

test('regular collection ends on June 30 with only a bounded tail for registered games',async()=>{
  const end=Date.parse('2027-06-30T22:00:00Z');
  const prior=snapshot([historical],end-12*hour);
  assert.equal(nextDue(prior,end),end);
  const {open,calls}=mock([historical,fixture(2,end-hour),fixture(3,end+hour)]);
  const last=await collect({open,prior,now:end});
  assert.deepEqual(calls,['team',2,'close']);
  assert.equal(nextDue(last,end+minute),end+15*minute);
  assert.equal(nextDue(snapshot([historical],end),end+minute),Infinity);
  assert.equal(nextDue(null,end+minute),Infinity);
  assert.equal(nextDue(last,end+7*24*hour-hour),Infinity);
  assert.equal(await collect({open,prior:last,now:end+7*24*hour}),last);
  assert.deepEqual(calls,['team',2,'close']);
});
