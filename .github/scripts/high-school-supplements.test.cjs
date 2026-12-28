'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {normalizeRecord} = require('./high-school-lib/high-school-records');
const {parseBellaSchool, parseGrind, parsePaulVI, collectSupplements, schoolUrl, grind, opponentUrl} =
  require('./high-school-lib/high-school-supplements');

const now = new Date('2026-12-28T00:00:00Z');
const header = url => '<link rel="canonical" href="'+url+'">';
const school = header(schoolUrl)+'<h1>2026–27 Bella Vista Basketball Schedules</h1>'+
  '<h4>NIKE EYBL SCHOLASTIC — RESULTS</h4>'+
  '<li><p>Nov 12 | Elite Sports Academy | W 76–56</p></li>'+
  '<li><p>Nov 23 | Southeastern Prep | W 87–86</p></li>'+
  '<li><p>Nov 24 | Fort Erie | L 51–54</p></li>'+
  '<h4>SHOWCASE RESULTS (NON-LEAGUE)</h4><li><p>Dec 12 | Dynamic Prep, Hoophall West | W 64–54</p></li>'+
  '<h4>NIKE EYBL SCHOLASTIC — UPCOMING</h4>'+
  '<li><p>Dec 19–22 | ʻIolani Classic bracket games | TBD</p></li>'+
  '<li><p>Dec 29 | Montverde Academy | 7:30 PM listed, Franklin, TN</p></li>'+
  '<li><p>Jan 11 | Opponent TBD | Time TBD</p></li>'+
  '<li><p>Jan 15 | The Masters Academy | 5 PM AZ (7 PM ET), Springfield, MA</p></li>'+
  '<li><p>Jan 18 | Prince George’s Christian Academy | Time and venue TBD, Morgantown, WV</p></li>'+
  '<li><p>Feb 31 | Invalid Day | 3 PM</p></li>'+
  '<h4>GIRLS NATIONAL / GIRLS 1</h4><li><p>Jan 10 | Girls Rival | W 80–72</p></li>';
const opponent = '<title>St. Paul VI Catholic High School Team Page</title>'+
  '<option value="223869" selected="">Basketball - Boys Varsity</option>'+
  '<div class="team-schoolyear">2026 - 2027</div>'+
  '<div class="game game-2021271  Away tournament"><time class="game-date">'+
  '<span class="schedule-date">Saturday, 1/30/2027</span><span class="schedule-date">3:30 PM</span></time>'+
  '<h3 class="h4-style schedule-title">Basketball - Boys Varsity vs. Wasatch Academy @ Western Maryland Classic</h3>'+
  '<span class="winloss "></span><span class="score"></span>'+
  '<span class="schedule-location">Garrett College</span></div>';
const scored = opponent.replace('winloss ">', 'winloss Win">Win').replace('score">','score">68-60');
function box(name, players, total) {
  const row = cells => '<tr>'+cells.map(text=>'<td>'+text+'</td>').join('')+'</tr>';
  return '<table class="boxscore__team table"><caption>'+name+'</caption>'+
    row('# Player PTS REB AST STL BLK TO FG 3PT FT'.split(' '))+
    players.map(row).join('')+row(['Totals', total,0,0,0,0,1, total===87?'43-43':'43-43','0-0',total===87?'1-1':'0-0'])+'</table>';
}
const first = header(grind[0].url)+'<div>Season 2026-27 Location Daytona Beach Florida Event 2026 Grind Session Daytona Venue DME Academy</div>'+
  '<div>Bella Vista Prep (AZ) [M] 87 Final <time datetime="2026-11-23T16:30:00-05:00">11/23/26</time> Southeastern Prep (FL) [M] 86</div>'+
  '<table class="boxscore__periods"><tr><th>Team</th><th>Q1</th><th>Q2</th><th>Q3</th><th>Q4</th><th>Final</th></tr>'+
  '<tr><td>Southeastern Prep</td><td>23</td><td>21</td><td>24</td><td>19</td><td>86</td></tr>'+
  '<tr><td>CIA Bella Vista Prep</td><td>22</td><td>17</td><td>20</td><td>27</td><td>87</td></tr></table>'+
  box('Southeastern Prep',[[1,'Opponent',86,0,0,0,0,1,'43-43','0-0','0-0']],86)+
  box('CIA Bella Vista Prep',[[1,'Teammate',87,0,0,0,0,0,'43-43','0-0','1-1'],
    [30,'Yuchen Zhang',0,0,0,0,0,1,'0-0','0-0','0-0']],87);
const enabled = {bellaVistaSchool:true, grindSession:true, opponentSchedule:true};
const esa = {schoolId:'bella-vista',season:2027, id:'verified-esa', date:'2026-11-12',opponent:'Elite Sports Academy',
  venue:'home',sourceUrl:'https://www.bellavistacollegeprep.com/', state:'post',schoolScore:78,opponentScore:58};
test('school extracts only the boys EYBL and related showcase, with known or unresolved local times',()=>{
  const games = parseBellaSchool(school,now);
  assert.equal(games.length,7);
  assert.equal(games.find(g=>g.opponent==='Dynamic Prep').id,'hoophall-west-bella-vista-dynamic-prep');
  assert.equal(games.find(g=>g.opponent==='Montverde Academy').localTime,undefined);
  assert.equal(games.find(g=>g.date==='2027-01-15').localTime,'19:00');
  assert.equal(games.find(g=>g.date==='2027-01-18').id,'mp-ab62d5da-f0ab-4d63-b588-42cd53312d0a');
  games.forEach(normalizeRecord);
  assert.throws(()=>parseBellaSchool(school.replace('2026–27','2025–26'),now));
  assert.throws(()=>parseBellaSchool(school.replace('NIKE EYBL SCHOLASTIC — RESULTS','VARSITY RESULTS'),now));
  assert.ok(!parseBellaSchool(school.replace('W 87–86','L 87–86'),now).some(g=>g.opponent==='Southeastern Prep'));
  assert.ok(!parseBellaSchool(school,new Date('2026-11-20')).some(g=>g.state==='post'&&g.date>'2026-11-20'));
});
test('quarter discrepancy requires independent school evidence, validated box totals and exact player identity',()=>{
  const match = parseBellaSchool(school,now).find(g=>g.opponent==='Southeastern Prep');
  const warnings=[];
  const game = parseGrind(first,grind[0],match,now,msg=>warnings.push(msg));
  assert.ok(warnings.some(msg=>msg.includes('period')));
  assert.equal(game.localTime,'16:30');
  assert.equal(normalizeRecord(game).players[0].stats.PTS,'0');
  assert.equal(game.period,undefined);
  assert.throws(()=>parseGrind(first,grind[0],undefined,now));
  for(const body of [first.replace('Yuchen Zhang','Other Player'), first.replace('>30<','>31<'),
    first.replace('>Teammate</td><td>87','>Teammate</td><td>85'), first.replace('87 Final','87 Live'),
    first.replace('11/23/26','11/24/26'), first.replace('CIA Bella Vista Prep</caption>','Another squad</caption>'),
    first.replace('>23<','>20<'),first.replace('>1-1<','>1-2<')])
    assert.throws(()=>parseGrind(body,grind[0],match,now));
});
test('Paul VI exact varsity event in Maryland reverses opponent perspective only on an explicit valid final',()=>{
  const game=parsePaulVI(opponent,now);
  assert.equal(game.id,'pvi-2021271');
  assert.equal(game.state,'pre');
  assert.equal(game.localTime,'15:30');
  assert.equal(game.timeZone,'America/New_York');
  assert.throws(()=>parsePaulVI(scored,now));
  const result=parsePaulVI(scored,new Date('2027-01-31T06:00:00Z'));
  assert.equal(result.schoolScore,60);
  assert.equal(result.opponentScore,68);
  for (const bad of [opponent.replace('223869','223860'),opponent.replace('Wasatch Academy','Wasatch JV'),
    opponent.replace('Garrett College','Another College'),opponent.replace('1/30','1/31'),opponent+opponent,
    scored.replace('68-60','60-68')])assert.throws(()=>parsePaulVI(bad,new Date('2027-02-01')));
});
test('the CLI enables the three public sources by default and accepts independent opt-outs',()=>{
  const {supplementSettings}=require('./high-school-collector.cjs');
  assert.deepEqual(supplementSettings({}),enabled);
  for(const [key,variable] of [
    ['bellaVistaSchool','HS_BELLA_VISTA_SCHOOL_APPROVED'],
    ['grindSession','HS_GRIND_SESSION_APPROVED'],
    ['opponentSchedule','HS_OPPONENT_SCHEDULE_APPROVED'],
  ]) {
    for (const value of ['','true','TRUE'])
      assert.deepEqual(supplementSettings({[variable]:value}),enabled);
    for (const value of ['false','FALSE','invalid'])
      assert.deepEqual(supplementSettings({[variable]:value}),{...enabled,[key]:false});
  }
});

test('collect visits public pages on demand by default, respects individual opt-outs and skips idle checks',async()=>{
  const {collect}=require('./high-school-collector.cjs');
  const sources=new Map([[schoolUrl,school],[opponentUrl,opponent],[grind[0].url,first],[grind[1].url,null]]);
  async function run(options={}){
    const calls=[];
    const result=await collect({now,...options,fetchText:async url=>{
      calls.push(url);
      if(sources.get(url))return sources.get(url);
      throw Error('offline');
    }});
    return {result,calls,visited:calls.filter(url=>sources.has(url))};
  }
  const {result,visited}=await run();
  assert.deepEqual(visited,[schoolUrl,grind[0].url,grind[1].url,opponentUrl]);
  const rows=result.schools.flatMap(s=>s.games);
  assert.equal(rows.find(g=>g.id===grind[0].id).players[0].stats.TO,'1');
  assert.ok(rows.some(g=>g.id==='pvi-2021271'));
  assert.deepEqual((await run({supplements:{grindSession:false}})).visited,[schoolUrl,opponentUrl]);
  assert.deepEqual((await run({supplements:{opponentSchedule:false}})).visited,[schoolUrl,grind[0].url,grind[1].url]);
  // Without a confirmed school final there is no reason to visit the box page.
  assert.deepEqual((await run({supplements:{bellaVistaSchool:false}})).visited,[opponentUrl]);
  assert.deepEqual((await run({supplements:{bellaVistaSchool:false,grindSession:false,opponentSchedule:false}})).visited,[]);
  assert.deepEqual((await run({postgameOnly:true})).calls,[]);
});

test('full run, missing evidence, replay, explicit adapter settings and strict request caps',async()=>{
  const reads=[], reports=[];
  const read = async url=>{
    reads.push(url);
    if(url===schoolUrl)return school;
    if(url===opponentUrl)return opponent;
    if(url===grind[0].url)return first;
    throw Error('upstream unavailable');
  };
  const args={read,now,budget:3,report:(...report)=>reports.push(report)};
  const previous={games:[esa]};
  for (const patches of [{},{enabled,due:new Set(['bella-vista:unrelated']),previous},{enabled,budget:0}])
    await collectSupplements('bella-vista',[esa],{...args,...patches});
  await collectSupplements('veritas-national',[],{...args,enabled});
  assert.equal(reads.length,0);
  const games=await collectSupplements('bella-vista',[esa],{...args,enabled,previous});
  assert.equal(reads.length,3);
  assert.equal(games.find(g=>g.id===esa.id).schoolScore,78);
  assert.ok(reports.some(r=>r[1]==='warning'&&r[2].includes('conflict')));
  assert.equal(games.find(g=>g.opponent==='Southeastern Prep').players[0].playerId,'zhangyuchen');
  assert.equal(games.find(g=>g.opponent==='Fort Erie').players,undefined);
  reads.length=0;
  await collectSupplements('bella-vista',[],{...args,previous:{games},enabled,budget:2});
  assert.deepEqual(reads,[schoolUrl,grind[1].url]);
  reads.length=0;
  const [pvi]=await collectSupplements('wasatch-national',[],{...args,enabled});
  assert.equal(pvi.id,'pvi-2021271');
  assert.deepEqual(reads,[opponentUrl]);
  await collectSupplements('wasatch-national',[pvi],{...args,enabled,previous:{games:[pvi]}});
  assert.equal(reads.length,1);
});
test('only the missing target can consume a box slot, including a genuine zero with incomplete fields',async()=>{
  const target=parseBellaSchool(school,now).find(g=>g.id===grind[0].id);
  const calls=[];
  const args={now,due:new Set(['bella-vista:'+target.id]),budget:3,enabled,
    read:async (url,opts)=>{calls.push(url);assert.equal(opts.optional,true);return first;}};
  const partial={...target,players:[{playerId:'zhangyuchen',stats:{PTS:0}}]};
  const [result]=await collectSupplements('bella-vista',[partial],{...args,previous:{games:[partial]}});
  assert.deepEqual(calls,[grind[0].url]);
  assert.equal(result.players[0].stats.TO,'1');
  assert.equal(result.players[0].stats.PTS,'0');
  calls.length=0;
  for (const record of [result,{...target,players:[{playerId:'zhangyuchen',dnp:true,reason:'explicit DNP'}]}]) {
    await collectSupplements('bella-vista',[record],{...args,previous:{games:[record]}});
  }
  assert.equal(calls.length,0);
  const conflict={...target,players:[{playerId:'zhangyuchen',stats:{PTS:5}}]};
  const retained=await collectSupplements('bella-vista',[conflict],args);
  assert.deepEqual(retained,[conflict]);
});
test('do not publish old games as a new read after a failed supplement, or reopen postponed games',async()=>{
  const schedule=parsePaulVI(opponent,now);
  const previous={games:[schedule]};
  const calls=[];
  const args={now:new Date('2027-01-31T06:00:00Z'),due:new Set(['wasatch-national:'+schedule.id]),
    budget:1,enabled,previous,read:async url=>{calls.push(url);throw Error('unavailable');}};
  for (const rows of [null,[]]) assert.equal(await collectSupplements('wasatch-national',rows,args),rows);
  assert.equal(calls.length,2);
  const postponed={...schedule,scheduleStatus:'postponed'};
  const complete=parsePaulVI(scored,args.now);
  for (const record of [postponed,complete]) {
    await collectSupplements('wasatch-national',[record],{...args,previous:{games:[record]}});
  }
  assert.equal(calls.length,2);
  const [final]=await collectSupplements('wasatch-national',[schedule],{...args,read:async()=>scored});
  assert.equal(final.id,schedule.id);
  assert.equal(final.state,'post');
  assert.equal(normalizeRecord(final).startsAt,'2027-01-30 20:30:00');
  assert.throws(()=>normalizeRecord({...final,opponent:'Other'}));
});
test('a school listing enriched from MaxPreps survives repeated rolling calendar publications',async()=>{
  const {publishSchool}=require('./high-school-collector.cjs');
  const {cnhoops}=require('./high-school-collector-evidence.json');
  const prior=cnhoops.games.find(g=>g.date==='2027-01-18');
  const other=parseBellaSchool(school,now).find(g=>g.date==='2027-01-15');
  let previous=null;
  for(let i=0;i<4;i++){
    const at=new Date(+now+i*3600000);
    const games=await collectSupplements('bella-vista',[other],{
      now:at,budget:1,previous,enabled:{bellaVistaSchool:true},read:async()=>school,
    });
    previous=publishSchool(previous,{schoolId:'bella-vista',games},at,assert.fail);
    assert.deepEqual(previous.games.filter(g=>g.id===prior.id),[prior]);
  }
});

test('exact school fixtures preserve IDs, known local time and final evidence across rolling calendars',async()=>{
  const base=parseBellaSchool(school,now);
  const game={...base.find(g=>g.date==='2027-01-18'),id:'existing',localTime:'10:45',timeZone:'America/New_York'};
  const current={...base.find(g=>g.date==='2026-11-23'),opponent:'Another team',id:'same-day-conflict'};
  const records=[game,current,esa];
  const args={now,budget:3,enabled:{bellaVistaSchool:true},previous:{games:records},read:async()=>school};
  const result=await collectSupplements('bella-vista',records,args);
  assert.deepEqual(result.filter(g=>g.date===game.date),[game]);
  assert.deepEqual(result.filter(g=>g.date===current.date),[current]);
  assert.deepEqual(result.filter(g=>g.date===esa.date),[esa]);
  const [retained]=await collectSupplements('bella-vista',[game],{...args,read:async()=>'<html>not a schedule</html>'});
  assert.deepEqual(retained,game);
  assert.equal((await collectSupplements('bella-vista',[],{...args,previous:null})).some(g=>g.date===esa.date),false);
});
test('no guessed time, invented brackets or misattributed doubleheaders',()=>{
  const dup=school.replace('<li><p>Nov 24','<li><p>Nov 23 | Another team | W 77–76</p></li><li><p>Nov 24');
  assert.equal(parseBellaSchool(dup,now).some(g=>g.date==='2026-11-23'),false);
  const times=school.replace('7 PM ET','6 PM ET').replace('Jan 11 | Opponent TBD','Jan 11 | Team, JV');
  const parsed=parseBellaSchool(times,now);
  assert.equal(parsed.find(g=>g.date==='2027-01-15').localTime,undefined);
  assert.equal(parsed.some(g=>g.date==='2027-01-11'),false);
  assert.throws(()=>parseBellaSchool(school.replace(schoolUrl,schoolUrl+'/wrong'),now));
});
test('a successful supplement cannot replace the old season when the primary calendar is unavailable',async()=>{
  const future={...esa,id:'original-nike',opponent:'Monarch Academy',date:'2027-01-17',
    state:'pre',schoolScore:undefined,opponentScore:undefined,localTime:'16:00',timeZone:'America/New_York'};
  const old=[esa,future,{...future,id:'another-nike',date:'2027-02-26',opponent:'Other opponent'}];
  const args={now,enabled:{bellaVistaSchool:true},budget:1,previous:{games:old},read:async()=>school};
  for (const base of [null,[],[{...future,id:'bootstrap-alias',bootstrap:true}]]) {
    const next=await collectSupplements('bella-vista',base,args);
    for (const row of old) assert.deepEqual(next.filter(g=>g.date===row.date),[row]);
    assert.ok(next.some(g=>g.opponent==='Dynamic Prep'));
  }
});
