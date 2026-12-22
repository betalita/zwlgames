'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {collect} = require('./high-school-collector.cjs');
const {HIGH_SCHOOL_PLAYERS, SCHOOLS} = require('./high-school-lib/high-school-roster');
const {NIKE_FIXTURES} = require('./high-school-lib/high-school-nike');
const {MAXPREPS} = require('./high-school-lib/high-school-external');
const {LISTING} = require('./high-school-media.cjs');
const now = new Date('2026-11-13T04:20:00Z');
const entry = (i, pending=false) => {
  const {schoolId} = HIGH_SCHOOL_PLAYERS[i];
  return {schoolId,mode:'automatic',fetchedAt:'2026-11-13T03:00:00.000Z',games:[{
    id:'fixture-'+schoolId,schoolId,season:2027,date:'2026-11-12',localTime:'19:00',timeZone:'America/Phoenix',
    opponent:'Elite Sports Academy',venue:'unknown',sourceUrl:SCHOOLS[schoolId].url,
    ...(pending?{state:'pre'}:{state:'post',schoolScore:78,opponentScore:58,players:[]})
  }]};
};
const run = async(schools, options = {}) => {
  const calls=[];
  const result=await collect({previous:{schools},postgameOnly:true,now,fetchText:async url=>{
    calls.push(url);throw Error('HTTP 503');
  },...options});
  return {calls,result};
};
test('first two places prioritize missing scores and the last rotates by age',async()=>{
  const schools=[entry(0),entry(1),entry(2),entry(3,true),entry(4,true)];
  const {result}=await run(schools);
  assert.deepEqual(Object.keys(result.schoolChecks).sort(),[0,3,4].map(i=>schools[i].schoolId).sort());
  assert.equal(Object.keys(result.postgameChecks).length,3);
  const scoped=await run(schools,{schoolIds:[schools[1].schoolId]});
  assert.deepEqual(Object.keys(scoped.result.schoolChecks),[schools[1].schoolId]);
});
test('stats-only failures keep verified results and timestamps, and still try the box feeds',async()=>{
  const prior=entry(3);
  const {calls,result}=await run([prior]);
  assert.ok(!calls.includes(SCHOOLS[prior.schoolId].url));
  assert.ok(!calls.includes(MAXPREPS[prior.schoolId].url));
  assert.ok(calls.some(url=>url.includes('legitgm.com/stats/team')));
  assert.ok(calls.includes(NIKE_FIXTURES)&&calls.includes(LISTING));
  assert.equal(result.schoolChecks[prior.schoolId].status,'source_error');
  assert.deepEqual(result.schools,[prior]);
  assert.equal(Object.values(result.postgameChecks)[0].lastCheckedAt,now.toISOString());
});
test('shared listings count once per request and once per school without refreshing old fixtures',async()=>{
  const schools=[entry(0),entry(2)], calls=[];
  const {result}=await run(schools,{fetchText:async url=>{
    calls.push(url);if(url===LISTING)return '<a href="/">nothing relevant</a>';throw Error('offline');
  }});
  assert.equal(calls.filter(u=>u===LISTING).length,1);
  assert.ok(!calls.includes(SCHOOLS[schools[1].schoolId].url));
  assert.deepEqual(result.schools,schools);
  assert.equal(Object.keys(result.postgameChecks).length,2);
  for(const e of schools)assert.equal(result.schoolChecks[e.schoolId].status,'ok');
});
test('never skip the score path when the school needs a result, is stale or during full refresh',async()=>{
  const prior=entry(3);
  for(const [school,opts] of [[entry(3,true),{}],[{...prior,fetchedAt:'2026-11-12T03:00:00.000Z'},{}],[prior,{postgameOnly:false}]]){
    const {calls}=await run([school],opts);
    assert.ok(calls.includes(MAXPREPS[school.schoolId].url));
  }
});
test('box links retain the leading two, rotate the remainder and stay within four reads',async()=>{
  const schools=[entry(3)], batches=[];
  let previous={schools};
  for(const minute of [0,20]){
    const seen=[];
    const {result}=await run(schools,{previous,now:new Date(+now+minute*60000),fetchText:async url=>{
      if(url.includes('/stats/team?'))return Array.from({length:6},(_,i)=>'<a href="/stats/game/00000000-0000-0000-0000-00000000000'+i+'">box</a>').join('');
      if(url.includes('/stats/game/')){seen.push(url.at(-7));return '<html>report pending</html>';}
      throw Error('offline');
    }});
    batches.push(seen);previous=result;
  }
  assert.deepEqual(batches,[['0','1','2','3'],['0','1','4','5']]);
});
