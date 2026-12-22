'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { fetchOfficialSource } = require('./high-school-lib/official-source-fetch');
const { MAXPREPS, LEGIT_TEAMS, WASATCH_MAXPREPS } = require('./high-school-lib/high-school-external');
const { LISTING, HUPU_LISTINGS, DAILY_ARCHIVE } = require('./high-school-media.cjs');
const { createReader } = require('./high-school-collector-backoff.cjs');
const { collect } = require('./high-school-collector.cjs');
const { SCHOOLS } = require('./high-school-lib/high-school-roster');
const { SEEDS } = require('./high-school-lib/high-school-schedule-seeds');

const start = Date.parse('2026-12-22T10:25:00Z');
const minute = 60000;
const forbidden = () => { throw Object.assign(Error('private response text'), { status:403 }); };
function run(previous, minutes, fetchText = forbidden) {
  const calls = [], accesses = [];
  const reader = createReader({ previous, now:new Date(start + minutes * minute),
    fetchText:url => { calls.push(url); return fetchText(url); }, onAccess:() => accesses.push(true) });
  return { ...reader, calls, accesses };
}

test('only HTTP denials are remembered once per URL across runs and recovery clears them', async () => {
  const first = run(null, 0);
  const promise = first.read(LISTING);
  assert.equal(first.read(LISTING), promise);
  await assert.rejects(promise, /HTTP 403/);
  assert.deepEqual(first.calls, [LISTING]);
  const state = JSON.parse(JSON.stringify(first.sourceBackoff));
  assert.deepEqual(Object.values(state), [{ status:403, failures:1, failedAt:start, retryAt:start + 15*minute }]);
  assert.doesNotMatch(JSON.stringify(state), /https|private/);
  const previous = { sourceBackoff:state };
  const held = run(previous, 10);
  await assert.rejects(held.read(LISTING), /cooldown/);
  assert.deepEqual(held.calls, []);
  assert.deepEqual(held.accesses, []);
  assert.deepEqual(held.sourceBackoff, state);
  const retry = run(previous, 15);
  await assert.rejects(retry.read(LISTING), /HTTP 403/);
  assert.deepEqual(Object.values(retry.sourceBackoff), [{ status:403, failures:2, failedAt:start+15*minute, retryAt:start+45*minute }]);
  assert.deepEqual(first.sourceBackoff, state);
  const recovered = run(retry, 45, () => 'ok');
  assert.equal(await recovered.read(LISTING), 'ok');
  assert.deepEqual(recovered.sourceBackoff, {});
  assert.deepEqual(recovered.calls, [LISTING]);
});

test('HTTP 429 honors bounded Retry-After without another request and stores no server text', async () => {
  for (const [header, wait] of [['3600',60], [new Date(start+42*minute).toUTCString(),42], ['99999999',360], ['private',15]]) {
    const first = run(null, 0, url => fetchOfficialSource(url, new URL(url).hostname, {
      fetchImpl:async () => new Response(null, { status:429, headers:{'retry-after':header} })
    }));
    await assert.rejects(first.read(DAILY_ARCHIVE), /HTTP 429/);
    assert.deepEqual(Object.values(first.sourceBackoff), [{ status:429, failures:1, failedAt:start, retryAt:start+wait*minute }]);
    const next = run(first, wait-1);
    await assert.rejects(next.read(DAILY_ARCHIVE), /cooldown/);
    assert.deepEqual(next.calls, []);
  }
});

test('reject unrelated URLs, malformed state, stale counters, parser errors and transport outages', async () => {
  const initial = run(null, 0);
  for (const url of [LISTING+'?token=private', 'https://legitgm.com/stats/game/secret/print',
    SCHOOLS['wasatch-national'].url, HUPU_LISTINGS[1]]) await assert.rejects(initial.read(url,{optional:true}));
  assert.deepEqual(initial.sourceBackoff, {});
  await assert.rejects(initial.read(LISTING));
  const [[key, record]] = Object.entries(initial.sourceBackoff);
  for (const patch of [{failures:1.1},{status:500},{failedAt:start+1},{retryAt:start+361*minute}]) {
    assert.deepEqual(run({sourceBackoff:{[key]:{...record,...patch},secret:record}},0).sourceBackoff, {});
  }
  assert.deepEqual(run(initial, 24*60).sourceBackoff, {});
  for (const message of ['MaxPreps identity payload missing','HTTP 500','fetch failed','article HTTP 403']) {
    const failed = run(null,0,()=>{throw Error(message);});
    await assert.rejects(failed.read(LISTING));
    assert.deepEqual(failed.sourceBackoff, {});
  }
});

test('Veritas retains the last score path, other sources and real postgame receipts during cooldown', async () => {
  const schoolId='veritas-national', url=MAXPREPS[schoolId].url;
  const team='https://legitgm.com/stats/team?team='+LEGIT_TEAMS[schoolId].id;
  const prior = run(null, 0);
  for (const endpoint of [url,team,LISTING,HUPU_LISTINGS[0]]) await assert.rejects(prior.read(endpoint,{optional:true}));
  const seed=SEEDS.find(row=>row.schoolId===schoolId);
  const now=new Date(seed.date+'T00:00:00Z');
  now.setUTCHours(30);
  const previous={
    schools:[{ schoolId,games:[seed],mode:'automatic',fetchedAt:new Date(now-30*minute).toISOString() }],
    sourceBackoff:Object.fromEntries(Object.entries(prior.sourceBackoff).map(([key,v])=>[key,
      {...v,failedAt:now.getTime()-minute,retryAt:now.getTime()+14*minute}]))
  };
  const calls=[];
  const snapshot=await collect({previous,now,postgameOnly:true,schoolIds:[schoolId],fetchText:async target=>{
    calls.push(target);
    if(target===SCHOOLS[schoolId].url)return 'season';
    throw Error('HTTP 403');
  }});
  for (const target of [SCHOOLS[schoolId].url,url,team,HUPU_LISTINGS[1]]) assert.ok(calls.includes(target),target);
  assert.ok(!calls.includes(LISTING)&&!calls.includes(HUPU_LISTINGS[0]));
  assert.equal(snapshot.sources.filter(s=>s.status==='skipped').length,2);
  assert.equal(snapshot.schoolChecks[schoolId].attemptedAt,now.toISOString());
  assert.equal(snapshot.postgameChecks[schoolId+':'+seed.id].lastCheckedAt,now.toISOString());
  assert.equal(await collect({previous:snapshot,now,postgameOnly:true,schoolIds:[schoolId],fetchText:assert.fail}),snapshot);
});

test('cooldown can only affect the exact denied team URL', async () => {
  const schoolId='wasatch-national';
  const team='https://legitgm.com/stats/team?team='+LEGIT_TEAMS[schoolId].id;
  const first=run(null,0);
  await assert.rejects(first.read(team,{optional:true}));
  const other=run(first,1);
  await assert.rejects(other.read(team,{optional:true}),/cooldown/);
  await assert.rejects(other.read(WASATCH_MAXPREPS.url,{optional:true}),/HTTP 403/);
  assert.deepEqual(other.calls,[WASATCH_MAXPREPS.url]);
  assert.equal(Object.keys(other.sourceBackoff).length,2);
});

test('a saved Iolani fixture cannot suppress MaxPreps when the organizer feed goes offline', async () => {
  const schoolId='wasatch-national', now=new Date(start+minute);
  const {url,parseIolani}=require('./high-school-lib/high-school-iolani');
  const html=require('node:fs').readFileSync(__dirname+'/fixtures/iolani-2026.html','utf8')
    .replace(' W13 ',' Wasatch, UT ').replace(' W14 ',' Father Judge, PA ');
  const game=parseIolani(html,now).find(g=>g.id==='iolani-2026-game-24');
  const completed=SEEDS.filter(g=>g.schoolId===schoolId&&g.date<'2026-12-20')
    .map(g=>({...g,state:'post',schoolScore:g.localTime?80:58,opponentScore:g.localTime?35:64}));
  const team='https://legitgm.com/stats/team?team='+LEGIT_TEAMS[schoolId].id;
  const prior=run(null,0);
  for(const target of [WASATCH_MAXPREPS.url,team]) await assert.rejects(prior.read(target,{optional:true}));
  const previous={sourceBackoff:prior.sourceBackoff, schools:[{
    schoolId, mode:'automatic', fetchedAt:new Date(start).toISOString(), games:[...completed,game]
  }]};
  for(const available of [true,false]){
    const calls=[];
    const result=await collect({previous,now,postgameOnly:true,schoolIds:[schoolId],fetchText:async target=>{
      calls.push(target);
      if(target===SCHOOLS[schoolId].url)return '2026-27-Schedule.pdf';
      if(available&&target===url)return html;
      throw Error('HTTP 403');
    }});
    assert.equal(calls.filter(v=>v===url).length,1);
    assert.equal(calls.includes(WASATCH_MAXPREPS.url),!available);
    assert.ok(calls.includes(team));
    assert.equal(result.sources.find(s=>s.source==='maxpreps-finals').status,available?'skipped':'error');
    assert.equal(result.schools[0].games.find(g=>g.id===game.id).state,'pre');
  }
});
