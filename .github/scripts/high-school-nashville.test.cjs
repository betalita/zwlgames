'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {collect}=require('./high-school-collector.cjs');
const {normalizeRecord}=require('./high-school-lib/high-school-records');
const {SCHOOLS}=require('./high-school-lib/high-school-roster');
const url='https://battle-for-nashville.com/boys', schoolId='providence-tn-varsity';
const placeholder={id:'0e4b53b5fe32444bef5ab4e719e12399',schoolId,season:2027,date:'2026-12-28',
 opponent:'Battle for Nashville',venue:'away',state:'pre',timeZone:'America/Chicago',sourceUrl:SCHOOLS[schoolId].url};
const page=results=>`Boys bracket · 16 teams<h2>2026 Bracket</h2>Dec 28–31, 2026 · Franklin, TN
Day 1: Mon, Dec 28<script>
const BFN_RESULTS = ${JSON.stringify(results)};
const BFN_BOX_COLS = ['MIN','PTS','REB','AST','STL','BLK','TO','FG','3PT','FT'];
const pca = { season: '2026-27 Varsity', roster: [['10','Zhenhe “Jack” Liu','F']] };
const r1 = [['G1 · 12:00 PM', 'Houston', 'Page'], ['G2 · 4:30 PM', 'PCA', 'Knox Webb'], ['G3 · 7:30 PM', 'Brentwood Academy', 'Brentwood'], ['G4 · 3:00 PM', 'Briarcrest', 'Kirkwood'], ['G5 · 10:30 AM', 'North Mecklenburg (NC)', "St. George's"], ['G6 · 1:30 PM', 'Whitehaven', 'Goodpasture'], ['G7 · 6:00 PM', 'BGA', 'Bryant (AR)'], ['G8 · 9:00 AM', 'Great Crossing (KY)', 'Independence']];
const qf = ['QF1 · 12:00 PM', 'QF2 · 3:00 PM', 'QF3 · 10:30 AM', 'QF4 · 1:30 PM'];
const cq = [['C1 · 9:00 AM', true], ['C2 · 12:00 PM', true], ['C3 · 9:00 AM', false], ['C4 · 10:30 AM', true]];
{ time: '4:30', home: 'Knox Webb', away: 'PCA' }
</script>`;
// Synthetic scores for the as-yet unplayed tournament.
const line=['10','Jack Liu','26:17',14,9,1,0,2,3,'5-9','0-0','4-4'];
const result={scores:{PCA:62,'Knox Webb':57},box:{PCA:{rows:[line,['1','Another Player','20:00',48,0,0,0,0,0,'20-25','8-9','0-0']]}}};
const play=async(html, games=[placeholder], at='2026-12-29T02:00:00Z',postgameOnly=false)=>{
 const now=new Date(at),calls=[];
 const previous={schools:[{schoolId,games,mode:'automatic',fetchedAt:new Date(+now-3600000).toISOString()}]};
 const snapshot=await collect({previous,now,postgameOnly,fetchText:async u=>{
  calls.push(u);if(u===url&&html)return html;throw Error('offline');
 }});
 const saved=snapshot.schools.find(s=>s.schoolId===schoolId);
 return {calls,snapshot,games:saved.games};
};
test('Nashville replaces just the tournament placeholder and preserves its identity across failure',async()=>{
 const {games,calls}=await play(page({} ),[placeholder],'2026-12-24T01:00:00Z');
 assert.equal(calls.filter(u=>u===url).length,1);
 assert.deepEqual(games.map(g=>[g.id,g.opponent,g.state,g.sourceUrl,normalizeRecord(g).startsAt]),
  [[placeholder.id,'Knox Webb','pre',url,'2026-12-28 22:30:00']]);
 assert.deepEqual((await play(null,games)).games,games);
 const other={...placeholder,opponent:'Webb JV'};
 assert.deepEqual((await play(page({}),[other])).games,[other]);
 const cancelled={...placeholder,scheduleStatus:'cancelled'};
 assert.deepEqual((await play(page({}),[cancelled])).games,[cancelled]);
 for(const html of [page({}).replace('2026 Bracket','2025 Bracket'),page({}).replace('Jack','Josh'),
   page({}).replace('4:30 PM','6:30 PM'),page({}).replace('Knox Webb','Different team')]){
   assert.deepEqual((await play(html)).games,[placeholder]);
 }
});
test('Nashville imports only an explicit team final with a unique verified player and balanced box',async()=>{
 // An undated-time calendar placeholder must not trigger a premature check.
 const early=await play(page({G2:result}),[placeholder],undefined,true);
 assert.deepEqual(early.calls,[]);
 const scheduled=await play(page({}),[placeholder],'2026-12-27T01:00:00Z');
 const {games}=await play(page({G2:result}),scheduled.games,undefined,true);
 assert.equal(games[0].schoolScore,62);
 assert.equal(games[0].opponentScore,57);
 const [p]=normalizeRecord(games[0]).players;
 assert.equal(p.playerId,'liuzhenhe');
 assert.deepEqual(p.stats,{MIN:'26:17',PTS:'14',REB:'9',AST:'1',STL:'0',BLK:'2',TO:'3',FG:'5-9','3PT':'0-0',FT:'4-4'});
 for(const patch of [{status:'Live'},{final:false},{scores:{PCA:62,'Knox Webb JV':57}},{scores:{PCA:62,'Knox Webb':62}}]){
   assert.equal((await play(page({G2:{...result,...patch}}))).games[0].state,'pre');
 }
 for(const patch of [{box:null},{box:{PCA:{rows:[line,line]}}},{periods:{PCA:[1,2,3,4]}},
   {box:{PCA:{rows:[['8',...line.slice(1)],result.box.PCA.rows[1]]}}},{box:{PCA:{rows:[line]}}}]){
   const [g]=(await play(page({G2:{...result,...patch}}))).games;
   assert.equal(g.schoolScore,62);
   assert.equal(normalizeRecord(g).players[0].state,'missing');
 }
 assert.equal((await play(page({G2:result}),[placeholder],'2026-12-28T21:00:00Z')).games[0].state,'pre');
});
test('Nashville requires resolved previous rounds, avoids unrelated probes and respects the event window',async()=>{
 const prior={G1:{scores:{Houston:58,Page:50}},G2:result};
 const {games}=await play(page(prior));
 assert.deepEqual(games.map(g=>[g.date,g.opponent,g.localTime]),[['2026-12-28','Knox Webb','16:30'],['2026-12-29','Houston','12:00']]);
 assert.deepEqual((await play(page(prior),games)).games,games);
 assert.equal((await play(page({G2:result}))).games.length,1);
 assert.ok(!(await play(page(prior),[{...placeholder,id:'other',date:'2026-12-27',opponent:'Other'}],undefined,true)).calls.includes(url));
 assert.ok(!(await play(page(prior),[placeholder],'2027-01-09T04:00:00Z')).calls.includes(url));
});

test('Nashville follows both bracket paths through named opponents only and retains the last official schedule',async()=>{
 const final=(a,b)=>({scores:{[a]:71,[b]:55}});
 const winners={G1:final('Houston','Page'),G2:result,G3:final('Brentwood','Brentwood Academy'),G4:final('Kirkwood','Briarcrest'),
   G5:final('North Mecklenburg (NC)',"St. George's"),G6:final('Whitehaven','Goodpasture'),G7:final('BGA','Bryant (AR)'),
   G8:final('Independence','Great Crossing (KY)'),QF1:final('PCA','Houston'),QF2:final('Kirkwood','Brentwood'),
   QF3:final('Whitehaven','North Mecklenburg (NC)'),QF4:final('BGA','Independence'),SF1:final('PCA','Kirkwood'),
   SF2:final('Whitehaven','BGA')};
 const labels="'SF1 · 7:30 PM' 'SF2 · 4:30 PM' 'CS1 · 12:00 PM' 'CS2 · 1:30 PM' 'Final · 1:30 PM' 'Cons. Final · 10:30 AM'";
 const games=(await play(page(winners)+labels,[placeholder],'2026-12-31T09:00:00Z')).games;
 assert.deepEqual(games.map(g=>g.opponent),['Knox Webb','Houston','Kirkwood','Whitehaven']);
 const lost={...winners,G2:final('Knox Webb','PCA'),C1:final('PCA','Page'),C2:final('Briarcrest','Brentwood Academy')};
 const consolation=await play(page(lost)+labels,[placeholder],'2026-12-30T00:00:00Z');
 assert.deepEqual(consolation.games.map(g=>g.opponent),['Knox Webb','Page','Briarcrest']);
 const {collectNashville}=require('./high-school-lib/high-school-nashville');
 const fallback=await collectNashville([placeholder],games,async()=>{throw Error('offline');},()=>{},new Date('2026-12-31'));
 assert.deepEqual(fallback,games);
});

test('Nashville cannot upgrade another team, a moved game or a live result',async()=>{
 const resolved=(await play(page({}))).games[0];
 for(const row of [{...resolved,localTime:'19:00'},{...resolved,opponentSchoolId:'bella-vista',sourceUrl:placeholder.sourceUrl},
   {...resolved,schoolId:'bella-vista',sourceUrl:placeholder.sourceUrl}]){
   const {collectNashville}=require('./high-school-lib/high-school-nashville');
   const saved=await collectNashville([row],[row],async()=>page({G2:result}),()=>{},new Date('2026-12-29T04:00Z'));
   assert.deepEqual(saved,[row]);
 }
 for (const patch of [{isFinal:false},{live:true},{period:'Q2'},{status:'Scheduled'},{cancelled:true},{postponed:true}]) {
   assert.equal((await play(page({G2:{...result,...patch}}))).games[0].state,'pre');
 }
});

test('Nashville backs off denied schedule checks without suppressing a missing score',async()=>{
 const {createReader}=require('./high-school-collector-backoff.cjs');
 const {collectNashville}=require('./high-school-lib/high-school-nashville');
 let attempts=0;
 async function probe(at,previous){
  const now=new Date(at);
  const reader=createReader({previous,now,onAccess:()=>{},fetchText:async()=>{attempts++;throw Error('HTTP 429');}});
  await collectNashville([placeholder],[placeholder],reader.read,()=>{},now);
  return reader;
 }
 const blocked=await probe('2026-12-28T22:23Z');
 await probe('2026-12-28T22:26Z',blocked);
 assert.equal(attempts,1);
 await probe('2026-12-28T22:31Z',blocked);
 assert.equal(attempts,2);
});
