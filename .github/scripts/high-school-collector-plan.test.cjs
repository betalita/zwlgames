'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const { parseIolani, url } = require('./high-school-lib/high-school-iolani');
const { collect } = require('./high-school-collector.cjs');
const { NIKE_FIXTURES, NIKE_SEASON, NIKE_BOX_PREFIX } = require('./high-school-lib/high-school-nike');
const { LISTING } = require('./high-school-media.cjs');
const { normalizeRecord } = require('./high-school-lib/high-school-records');
const { REQUIRED_STATS } = require('./high-school-lib/high-school-postgame');
const { classifyGap } = require('./high-school-collector-plan.cjs');

const now = new Date('2026-12-23T10:00:00Z');
const schedule = fs.readFileSync(__dirname+'/fixtures/iolani-2026.html','utf8');
const results = schedule.replace('TOURNAMENT SCHEDULE','TOURNAMENT RESULTS')
  .replace(' W24 </h3> <h3></h3> Visitor: <h3> W23 </h3> <h3></h3>',
    ' Wasatch, UT </h3> <h3>55</h3> Visitor: <h3> St. Paul VI, VA </h3> <h3>68</h3>') +
  '<h3>2026 Boys Champion:</h3><h3>St. Paul VI, VA</h3><h3>Runner-up: Wasatch, UT</h3>';

test('Iolani results end the championship box before the separate standings', () => {
  const rows = parseIolani(results, now);
  const final = rows.find(g=>g.id==='iolani-2026-game-32');
  assert.deepEqual([final.opponent,final.schoolScore,final.opponentScore],['St. Paul VI',55,68]);
  for (const malformed of [
    results.replace('2026 BOYS','2027 BOYS'), results.replace('BOYS','GIRLS'),
    results + '<h1>2025 BOYS TOURNAMENT RESULTS</h1>',
    results.replace(url, url.replace('boys','girls')), results.replace('Game 28','Game 27'),
    results.replace('2026 Boys Champion:', 'Points'), results.replace('2026 Boys Champion:', '2025 Boys Champion:'),
    results.replace('<h3>68</h3> Championship', ''), results.replace('<h3>55</h3>','<h3>55</h3><h3>44</h3>'),
    results.replace('Game 26','Game 26</h4><h3>2026 Boys Champion:</h3><h4>')
  ]) assert.throws(()=>parseIolani(malformed,now), /Iolani/);
  const pending = results.replace('<h3>68</h3> Championship','<h3></h3> Championship');
  assert.equal(parseIolani(pending,now).find(g=>g.id===final.id).state,'pre');
});

const { detailBudget, nikeReviews } = require('./high-school-collector-plan.cjs');
const { HUPU_LISTINGS } = require('./high-school-media.cjs');
const schoolId = 'veritas-national';
const native = '013e5b3f-54d7-4135-a5bc-8dcc1de26d3f';
const game = {
  id:native, seasonId:NIKE_SEASON, seasonName:'2026-27', date:'2026-12-22', timeZone:'America/Los_Angeles',
  localTime:'19:00:00', time:'2026-12-23T03:00:00Z', status:'final', hasBox:true,
  a:{ id:'57ecec1a-9f83-57da-afc4-81d96c01e74c', name:'Veritas Academy', score:2 },
  b:{ id:'fd71ab7c-fff3-4287-af3a-9a61cbe4e9f7', name:'Example Prep', score:1 },
};
const line = { name:'Yixuan Yang', id:'6b471b78-8ffb-5c46-a306-94917076ee62', participation:'played',
  minutes:21, points:2, rebounds:1, assists:0, steals:0, blocks:0, turnovers:0, fouls:0,
  fgm:1, fga:1, tpm:0, tpa:0, ftm:0, fta:0 };
const box = { ...game, stale:false, feedUnavailable:false, boxSource:'cerebro', teams:[
  { ...game.a, total:{points:2}, players:[line] },
  { ...game.b, total:{points:1}, players:[{points:1}] },
]};
const prior = { id:'nike-'+native, sourceNativeId:'nike-'+native, schoolId, opponent:game.b.name, season:2027,
  date:game.date, localTime:'19:00', timeZone:game.timeZone, venue:'unknown', state:'post', sourceUrl:NIKE_FIXTURES,
  schoolScore:2, opponentScore:1, players:[] };
const at = new Date('2026-12-23T04:00:00.000Z');
const entry = row => ({ schoolId:row.schoolId, games:[row], mode:'automatic', fetchedAt:at.toISOString() });
const record = (row, attempts=0) => ({ schools:[entry(row)],
  postgameChecks:attempts ? { [row.schoolId+':'+row.id]:{
    attempts, lastCheckedAt:'2026-12-23T05:40:00.000Z', startsAt:normalizeRecord(row).startsAt, sourceDate:row.date,
  } } : {} });
const team = Array.from({length:4}, (_, i) =>
  '<a href="/stats/game/00000000-0000-0000-0000-00000000000'+i+'">print</a>').join('');
async function probe(previous, page, options = {}) {
  const calls=[];
  const result=await collect({ now, previous, postgameOnly:true, ...options, fetchText:async target=>{
    calls.push(target);
    if (target.includes('legitgm.com/stats/team?')) return team;
    if (target.includes('legitgm.com/stats/game/')) return 'not this fixture';
    if (target===NIKE_FIXTURES) return JSON.stringify({ defaultSeason:NIKE_SEASON, games:[game] });
    if (target===NIKE_BOX_PREFIX+native && page) return JSON.stringify(page);
    throw Error('offline');
  } });
  return { calls,result };
}

test('missing score, absent player, partial fields and explicit DNP use separate planning states', () => {
  assert.equal(classifyGap({...prior,state:'pre'}).kind,'score');
  assert.equal(classifyGap(prior).kind,'player');
  const complete = Object.fromEntries(REQUIRED_STATS.map(name=>[name,0]));
  const player = { playerId:'yangyixuan', stats:{...complete,MIN:null} };
  assert.deepEqual(classifyGap({...prior,players:[player]}),{ kind:'fields', fields:['MIN'] });
  assert.equal(classifyGap({...prior,players:[{...player,stats:complete}]}).kind,'complete');
  assert.equal(classifyGap({...prior,players:[{playerId:'yangyixuan',dnp:true,reason:'official'}]}).kind,'complete');
  assert.equal(classifyGap({...prior,players:[{...player,stats:complete}],opponentSchoolId:'bella-vista'}).kind,'player');
});

test('a complete Nike box closes all blind and media fallback reads before publication', async () => {
  const { calls,result } = await probe(record(prior), box);
  assert.deepEqual(calls,[NIKE_FIXTURES,NIKE_BOX_PREFIX+native]);
  const row=result.schools[0].games[0];
  assert.equal(classifyGap(row).kind,'complete');
  assert.equal(row.players[0].stats.PTS,'2');
  assert.equal(result.postgameChecks[schoolId+':'+row.id].attempts,1);
  assert.equal((await probe(result,box)).calls.length,0);
  const dnp={ ...box, teams:[{ ...box.teams[0], players:[{ ...line, participation:'dnp', points:0, minutes:0,
    rebounds:0, fgm:0, fga:0 },{ points:2 }] },box.teams[1]] };
  const absent=await probe(record(prior),dnp);
  assert.deepEqual(absent.calls,calls);
  assert.equal(absent.result.schools[0].games[0].players[0].dnp,true);
});

test('a rejected or incomplete Nike box permits other checked sources within the original request cap', async () => {
  const partial={...box,teams:[{...box.teams[0],players:[{...line,minutes:undefined}]},box.teams[1]]};
  for (const page of [null, {...box,stale:true}, partial]) {
    const {calls,result}=await probe(record(prior),page);
    assert.deepEqual(calls.slice(0,2),[NIKE_FIXTURES,NIKE_BOX_PREFIX+native]);
    assert.equal(calls.filter(u=>u.includes('/stats/game/')).length,4);
    for (const feed of [LISTING,...HUPU_LISTINGS]) assert.equal(calls.filter(v=>v===feed).length,1);
    assert.equal(calls.length,10);
    assert.equal(result.boxReviews,undefined);
    if (page===partial) assert.deepEqual(classifyGap(result.schools[0].games[0]),{kind:'fields',fields:['MIN']});
  }
});

test('a conflicting Nike box cannot suppress a compatible fallback for an incomplete final', async () => {
  const saved={...prior,sourceUrl:NIKE_BOX_PREFIX+native,players:[{playerId:'yangyixuan',stats:{REB:'2'}}]};
  const report=(name,player,score,rebounds)=>'<h2>'+name+' - '+score+'</h2><table>'+
    '<tr><th>Player</th><th>PTS</th><th>REB</th></tr>'+
    '<tr><td>'+player+'</td><td>'+score+'</td><td>'+rebounds+'</td></tr>'+
    '<tr><td>Team totals</td><td>'+score+'</td><td>'+rebounds+'</td></tr></table>';
  const fallback='<h1>Veritas Academy 2, Example Prep 1</h1>December 22, 2026'+
    report('Veritas Academy','Yixuan Yang',2,2)+report('Example Prep','Other Player',1,1);
  const dnp={...box,teams:[{...box.teams[0],players:[{...line,participation:'dnp',minutes:0,points:0,
    rebounds:0,fgm:0,fga:0},{points:2}]},box.teams[1]]};
  for (const incoming of [box,dnp]) {
    const calls=[];
    const result=await collect({now,previous:record(saved),postgameOnly:true,fetchText:async target=>{
      calls.push(target);
      if(target===NIKE_FIXTURES)return JSON.stringify({defaultSeason:NIKE_SEASON,games:[game]});
      if(target===NIKE_BOX_PREFIX+native)return JSON.stringify(incoming);
      if(target.includes('/stats/team?'))return team;
      if(target.includes('/stats/game/'))return fallback;
      throw Error('offline');
    }});
    assert.ok(calls.includes(LISTING));
    assert.ok(result.sources.some(s=>s.reason==='source_conflict'&&s.gameId===prior.id));
    assert.equal(result.boxReviews,undefined);
    const player=result.schools[0].games[0].players[0];
    assert.equal(player.stats.REB,'2');
    assert.equal(player.stats.PTS,'2');
    assert.equal(player.statSources.REB,saved.sourceUrl);
    assert.ok(player.statSources.PTS.startsWith('https://legitgm.com/'));
  }
});

test('a verified Nike box can still correct a media-only line for the same game', async () => {
  const {mediaResult}=require('./high-school-lib/high-school-media-evidence');
  const paragraphs=['美高热身赛，维里塔斯学院（加州）以2-1战胜Example Prep。','维里塔斯学院（加州）的杨易轩替补登场15分钟，拿下1分2篮板。'];
  const saved=mediaResult({sourceUrl:'https://news.zhibo8.com/nba/2026-12-23/abc123.htm',title:'杨易轩出场得到1分',
    publishedAt:'2026-12-23T06:00:00.000Z',paragraphs,
    bodyHash:require('node:crypto').createHash('sha256').update(paragraphs.join('\n')).digest('hex')},
  [{...prior,state:'pre',players:undefined,schoolScore:undefined,opponentScore:undefined}],now);
  assert.equal(saved.players[0].stats.PTS,'1');
  const {result,calls}=await probe(record(saved),box);
  const row=result.schools[0].games[0];
  assert.equal(row.players[0].stats.PTS,'2');
  assert.equal(row.sourceUrl,NIKE_BOX_PREFIX+native);
  assert.ok(result.boxReviews[native]);
  assert.ok(!calls.includes(LISTING));
});

test('complete box is rechecked daily, on feed revision and when its saved fields are incomplete', async () => {
  const { result } = await probe(record(prior),box);
  const saved=result.schools[0].games[0];
  const reviews=nikeReviews(result,now);
  assert.equal(reviews.shouldReadBox(saved,game),false);
  assert.equal(reviews.shouldReadBox(saved,{...game,updatedAt:now.toISOString()}),true);
  assert.equal(reviews.shouldReadBox({...saved,players:[]},game),true);
  assert.equal(nikeReviews(result,new Date(+now+86400000)).shouldReadBox(saved,game),true);
  const repeat=await probe(result,box,{postgameOnly:false});
  assert.ok(repeat.calls.includes(NIKE_FIXTURES));
  assert.ok(!repeat.calls.includes(NIKE_BOX_PREFIX+native));
  const changed=structuredClone(box);
  changed.teams[0].players[0].rebounds++;
  const corrected=await probe(result,changed,{postgameOnly:false,now:new Date(+now+86400000)});
  assert.ok(corrected.calls.includes(NIKE_BOX_PREFIX+native));
  assert.ok(corrected.result.sources.some(s=>s.reason==='source_conflict'&&s.gameId===prior.id));
  assert.equal(corrected.result.schools.find(e=>e.schoolId===schoolId).games.find(g=>g.id===prior.id).players[0].stats.REB,'1');
});

test('approved fallbacks and failed reads debit the same detail slots, cache hits cost nothing',async()=>{
  const cache=new Map(), seen=[];
  const budget=detailBudget(async url=>{if(!cache.has(url)){seen.push(url);cache.set(url,true);}if(url==='failed')throw Error('offline');},cache);
  for (const key of ['new','new','other']) await budget.supplement(key);
  await assert.rejects(budget.supplement('failed'),/offline/);
  await assert.rejects(budget.supplement('overflow'),/limit/);
  assert.equal(budget.remaining,1);
  assert.deepEqual(seen,['new','other','failed']);
});

test('resolved Iolani scores do not trigger unrelated Nike or score-only pages, remaining reports rotate', async () => {
  const full = parseIolani(results,now).find(g=>g.id==='iolani-2026-game-32');
  const row={...full,players:[{playerId:'zhangyizhaojie',stats:{PTS:12}}]};
  const snapshots=[2,3].map(n=>record(row,n));
  const visited=new Set();
  for (const previous of snapshots) {
    Object.values(previous.postgameChecks)[0].lastCheckedAt='2026-12-23T08:40:00.000Z';
    const {calls}=await probe(previous,null,{now:new Date('2026-12-23T13:00:00Z')});
    assert.ok(!calls.includes(url)&&!calls.includes(NIKE_FIXTURES));
    const boxes=calls.filter(u=>u.includes('/stats/game/'));
    assert.equal(calls.length,7);
    assert.equal(boxes.length,2);
    boxes.forEach(u=>visited.add(u));
    assert.ok(calls.includes(LISTING));
  }
  assert.equal(visited.size,4);
});

test('score-only feeds keep the first checks and stale recovery, then defer to full discovery',async()=>{
  const nd={ ...prior, schoolId:'notre-dame-prep-ny', id:'neprep-123456', sourceNativeId:'neprep-123456',
    sourceUrl:'https://www.neprepbasketball.net/team/272487/games' };
  // The offline calendar fails before the second page can be read.
  for (const [attempts,stale,expected] of [[0,false,1],[1,false,1],[2,false,0],[2,true,1]]) {
    const previous=record(nd,attempts);
    if (stale) previous.schools[0].fetchedAt='2026-12-22T04:00:00.000Z';
    const { calls,result }=await probe(previous);
    assert.equal(calls.filter(u=>u.includes('neprepbasketball.net')).length,expected);
    assert.ok(calls.includes(LISTING));
    assert.equal(result.schools[0].fetchedAt,previous.schools[0].fetchedAt);
    assert.equal(result.schoolChecks[nd.schoolId].status,'source_error');
  }
});

test('full schedule refresh retains previously announced Nike games during a fixture outage',async()=>{
  const upcoming={ ...prior, schoolId:'bella-vista', date:'2027-01-25', state:'pre', schoolScore:undefined,
    opponentScore:undefined,players:undefined };
  const calendar='BEGIN:VCALENDAR\nVERSION:2.0\nX-WR-TIMEZONE:America/Phoenix\nBEGIN:VEVENT\n'+
    'DTSTART:20261113T020000Z\nDTEND:20261113T033000Z\nSUMMARY:EYBL vs ESA\n'+
    "UID:'cba440a4501a277e8c272618817c6a4ebbb119d69256866696a66eab64e939ec@group\n"+
    " .calendar.google.com|07lv8qfl25l68g81r50fh5qefu'_20261113\nEND:VEVENT\nEND:VCALENDAR";
  const result=await collect({previous:record(upcoming),now,fetchText:async target=>{
    if(target.includes('events_ical.cfm'))return calendar;
    throw Error('HTTP 503');
  }});
  const bella=result.schools.find(e=>e.schoolId===upcoming.schoolId);
  assert.ok(bella.games.some(g=>g.opponent==='Elite Sports Academy'));
  assert.deepEqual(bella.games.filter(g=>g.id===upcoming.id),[upcoming]);
  assert.ok(result.sources.some(r=>r.schoolId===upcoming.schoolId&&r.source==='nike-eybl'&&r.status==='error'));
});

test('optional school, opponent and box sources share the existing bounded denial cooldown',async()=>{
  const { schoolUrl,opponentUrl,grind }=require('./high-school-lib/high-school-supplements');
  const { createReader }=require('./high-school-collector-backoff.cjs');
  const urls=[schoolUrl,opponentUrl,...grind.map(g=>g.url)];
  const calls=[];
  const options={now,fetchText:async url=>{calls.push(url);throw Error('HTTP 429');},onAccess:()=>{}};
  const reader=createReader(options);
  for(const u of urls)await assert.rejects(reader.read(u,{optional:true}),/429/);
  const held=createReader({...options,previous:reader,now:new Date(+now+60000)});
  const details=detailBudget(held.read,held.cache,held.skipped);
  for(const u of urls)await assert.rejects(details.supplement(u,{optional:true}),/cooldown/);
  assert.deepEqual(calls,urls);
  assert.equal(details.remaining,4);
});

test('urgent schools read first, shared fixtures advance once, published order stays stable',async()=>{
  const shared = {...prior, opponentSchoolId:'bella-vista',opponent:'CIA Bella Vista'};
  const pending = {...prior,id:'neprep-200',sourceNativeId:'neprep-200',schoolId:'notre-dame-prep-ny',
    sourceUrl:'https://www.neprepbasketball.net/team/272487/schedule',state:'pre',schoolScore:undefined,
    opponentScore:undefined,players:undefined };
  const previous={schools:[{...entry(shared),schoolId:'bella-vista'},entry(shared),entry(pending)]};
  const { calls,result }=await probe(previous);
  assert.equal(calls[0],pending.sourceUrl);
  assert.equal(calls.filter(u=>u===NIKE_FIXTURES).length,1);
  assert.equal(calls.filter(u=>u===LISTING).length,1);
  assert.equal(result.postgameChecks[schoolId+':'+shared.id].attempts,1);
  assert.deepEqual(result.schools.map(e=>e.schoolId),previous.schools.map(e=>e.schoolId));
});
