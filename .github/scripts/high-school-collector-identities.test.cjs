'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {collect,publishSchool,dueSchools}=require('./high-school-collector.cjs');
const {NIKE_SEASON,NIKE_BOX_PREFIX,NIKE_FIXTURES}=require('./high-school-lib/high-school-nike');
const {schoolUrl}=require('./high-school-lib/high-school-supplements');
const {normalizeRecord}=require('./high-school-lib/high-school-records');
const {cnhoops,'cnhoops-collectors':archive}=require('./high-school-collector-evidence.json');
const now=new Date('2026-12-28T02:00:00Z');
const entry=(games,at=now)=>({schoolId:games[0].schoolId,mode:'automatic',games,
  fetchedAt:new Date(+at-3600000).toISOString()});
const publish=(before,after,warn,at=now)=>publishSchool(before && entry(before,at),entry(after,at),at,warn).games;
const [legacy,prince]=cnhoops.games;
const [home]=archive.games;
const veritas=legacy.schoolId;
const iowa={...legacy,id:legacy.sourceNativeId,sourceUrl:NIKE_FIXTURES,players:[]};
const fid='nike-85116f58-fd57-5326-81ec-7a3b3f3d2050';
const faith={...iowa,id:fid,sourceNativeId:fid,date:'2026-11-24',opponent:'Faith Family',localTime:'14:00',
  sourceUrl:NIKE_BOX_PREFIX+fid.slice(5),schoolScore:60,opponentScore:55,
  players:[{playerId:'yangyixuan',stats:{PTS:4,MIN:'15:06'}}]};
const cliff={schoolId:veritas,id:legacy.id,date:faith.date,season:2027,opponent:'OCFFA',venue:'unknown',
  sourceUrl:'https://www.maxpreps.com/inter-state/basketball/game/oak-cliff-faith-family-academy-dallas-tx-vs-veritas-academy-ontario-ca/11-24-2026/?c='+legacy.id.slice(3),
  state:'post',schoolScore:60,opponentScore:55,players:[]};
const bid='mp-987a7478-3745-42e5-bc82-6555d44126e3';
const baylor={...home,id:bid,venue:'unknown',
  sourceUrl:'https://www.maxpreps.com/tn/basketball/game/baylor-chattanooga-vs-providence-christian-academy-murfreesboro/11-20-2026/?c='+bid.slice(3)};
const root='https://www.neprepbasketball.net/team/272487/';
const placeholder={schoolId:'notre-dame-prep-ny',id:'neprep-9534420',sourceNativeId:'neprep-9534420',
  date:'2026-11-20',opponent:'Peddie School (NJ)',venue:'neutral',season:2027,location:'Mercersburg',
  timeZone:'America/New_York',state:'pre',sourceUrl:root+'schedule'};
const peddie={...placeholder,id:'neprep-9967170',sourceNativeId:'neprep-9967170',state:'post',
  schoolScore:65,opponentScore:70,localTime:'19:30',sourceUrl:root+'games',players:[]};
const calendar={...prince,localTime:undefined,location:undefined,sourceUrl:schoolUrl};

test('reviewed records have the registered source, player and local clocks',()=>{
  assert.deepEqual([legacy,prince,home].map(g=>normalizeRecord(g).startsAt),
    ['2026-11-23 20:00:00','2027-01-18 15:45:00','2026-11-21 00:00:00']);
  assert.equal(legacy.sourceUrl,NIKE_BOX_PREFIX+iowa.id.slice(5));
  assert.deepEqual(legacy.players,[{playerId:'yangyixuan',stats:{MIN:'22:13',PTS:5,REB:7,AST:2,
    STL:0,BLK:0,TO:2,PF:2,FG:'2-3','3PT':'0-1',FT:'1-1'}}]);
});

test('legacy Iowa storage key never attaches its line to the next day OCFFA card',()=>{
  for (const old of [null,[legacy,faith],[iowa,cliff,faith]]) for(const rows of [[iowa,cliff,faith],[faith,cliff,iowa]]) {
    const games=publish(old,rows,assert.fail);
    assert.equal(games.length,2);
    assert.deepEqual(games.find(g=>g.id===iowa.id),{...legacy,id:iowa.id});
    assert.deepEqual(games.find(g=>g.id===fid),faith);
    assert.deepEqual(publish(games,rows,assert.fail),games);
  }
  const nikeUnderOldId={...faith,id:legacy.id,opponent:'OCFFA'};
  assert.deepEqual(publish([legacy],[nikeUnderOldId,iowa],assert.fail),[faith,{...legacy,id:iowa.id}]);
  const lone=publish(null,[cliff],(_,message)=>assert.match(message,/no confirmed Nike counterpart/));
  assert.deepEqual(lone,[cliff]);
});

test('reviewed source never overrides a new line or manufactures a missing matchup',()=>{
  const changed={...legacy,id:iowa.id,players:[{playerId:'yangyixuan',stats:{PTS:6}}]};
  assert.deepEqual(publish(null,[changed],assert.fail),[changed]);
  const warnings=[];
  const games=publish([legacy],[changed,faith],(row,m)=>warnings.push(m));
  assert.deepEqual(games,[{...legacy,id:iowa.id},faith]);
  assert.match(warnings[0],/player statistics conflict/);
  assert.deepEqual(publish(null,[faith],assert.fail),[faith]);
  assert.deepEqual(publish(null,[iowa],assert.fail,new Date('2026-11-25T08:00:00Z')),[iowa]);
});

test('conflicting identity, result and same-day evidence are not merged by name',()=>{
  for(const change of [{schoolScore:59},{date:'2026-11-23'},{opponent:'Faith Family'},
    {sourceUrl:cliff.sourceUrl.replace('11-24','11-23')},{localTime:'20:00',timeZone:'America/Denver'}]){
    const warnings=[];
    const games=publish(null,[faith,{...cliff,...change}],(g,m)=>warnings.push([g.id,m]));
    assert.equal(games.length,2);
    assert.deepEqual(games[0],faith);
    assert.equal(warnings[0][0],cliff.id);
    assert.match(warnings[0][1],/conflict.*2026-11-24/);
  }
  const warnings=[];
  const games=publish([legacy],[{...iowa,schoolScore:79}],(g,m)=>warnings.push(m));
  assert.deepEqual(games,[{...legacy,id:iowa.id}]);
  assert.match(warnings[0],/80-50.*79-50/);
});

test('Baylor has one school ID and keeps MaxPreps native ID only on its own URL',()=>{
  for(const previous of [null,[baylor],[home],[home,baylor]]) {
    const games=publish(previous,[baylor],assert.fail);
    assert.equal(games.length,1);
    const [game]=games;
    assert.deepEqual([game.id,game.localTime,game.venue,game.location],[home.id,'18:00','home','Murfreesboro, TN']);
    if (previous?.includes(home)) {
      assert.equal(game.sourceUrl,home.sourceUrl);
      assert.equal(game.sourceNativeId,undefined);
    } else {
      assert.equal(game.sourceUrl,baylor.sourceUrl);
      assert.equal(game.sourceNativeId,baylor.id);
    }
    assert.deepEqual(publish(games,[baylor],assert.fail),games);
  }
  for(const changed of [{localTime:'18:45'},{opponentScore:61},{venue:'away'},{sourceUrl:cliff.sourceUrl}]) {
    const warnings=[];
    const games=publish([home],[{...baylor,...changed}],(row,message)=>warnings.push(message));
    assert.equal(games.length,2);
    assert.deepEqual(games.find(g=>g.id===home.id),home);
    assert.equal(warnings.length,1);
  }
});

test('Baylor keeps the reviewed venue when a later school calendar omits the final',()=>{
  const other={...home,id:'450fcb11e2e9b6543226bd8062edf39b',opponent:'BGA',date:'2026-12-18',
    localTime:'19:30',schoolScore:55,opponentScore:57};
  const retained={...baylor,id:home.id,sourceNativeId:bid};
  for (const row of [baylor,retained]) {
    const games=publish([row],[other],assert.fail);
    const stored=games.find(g=>g.id===home.id);
    assert.deepEqual(stored,{...retained,venue:'home',location:'Murfreesboro, TN'});
    assert.deepEqual(publish(games,[other],assert.fail),games);
  }
  assert.deepEqual(publish(null,[other],assert.fail),[other]);
  assert.deepEqual(publishSchool(entry([retained]),null,now).games,[retained]);
});

test('Peddie requires exact pre and final evidence, with no second game on either slate',()=>{
  assert.deepEqual(publish([placeholder],[peddie],assert.fail),[peddie]);
  assert.deepEqual(publish([peddie],[placeholder],assert.fail),[peddie]);
  assert.deepEqual(publish(null,[placeholder,peddie],assert.fail),[peddie]);
  assert.deepEqual(publish(null,[placeholder],assert.fail),[placeholder]);
  const third={...placeholder,id:'neprep-8888',sourceNativeId:'neprep-8888'};
  for(const rows of [[peddie,third],[{...peddie,location:'Notre Dame'}],
    [{...peddie,localTime:'20:30'}],[{...peddie,sourceNativeId:'neprep-123'}],[{...peddie,schoolScore:64}]]) {
    const warnings=[];
    const games=publish([placeholder],rows,(g,m)=>warnings.push(m));
    assert.equal(games.length,rows.length+1);
    assert.ok(games.includes(placeholder));
    assert.equal(warnings.length,1);
  }
});

test('Prince George’s keeps verified information only for the exact neutral-site fixture',()=>{
  assert.deepEqual(publish(null,[calendar],assert.fail),[prince]);
  assert.deepEqual(publish([prince],[calendar],assert.fail),[prince]);
  assert.deepEqual(publish(null,[calendar],assert.fail,new Date('2026-12-01T00:00:00Z')),[calendar]);
  for(const changed of [{localTime:'11:45'},{location:'Other Gym'},{date:'2027-01-19'},{id:'new-id'},
    {venue:'home'},{scheduleStatus:'cancelled'},{opponent:'Other Academy'},{timeZone:'America/Chicago'}]) {
    const row={...calendar,...changed};
    assert.deepEqual(publish(null,[row],assert.fail),[row]);
  }
  const warnings=[];
  assert.deepEqual(publish([prince],[{...calendar,localTime:'10:30'}],(g,m)=>warnings.push(m)),[prince]);
  assert.equal(warnings.length,1);
});

test('retaining the reviewed tipoff stops at replacement, cancellation or tipoff',()=>{
  const other={...calendar,id:'other',date:'2027-01-15',opponent:'Other Academy'};
  for (const row of [{...calendar,scheduleStatus:'cancelled'}, {...calendar,date:'2027-01-19',id:'moved'},
      {...other,date:prince.date}]) {
    assert.deepEqual(publish([prince],[row],assert.fail),[row]);
  }
  assert.deepEqual(publish([prince],[other],assert.fail,new Date('2027-01-18T15:45:00Z')),[other]);
  assert.deepEqual(publish(null,[other],assert.fail),[other]);
});

test('full refresh and failed targeted rounds do not merge adjacent dates or refresh a failed school',async()=>{
  const at=new Date('2026-11-25T08:00:00Z');
  const pair=['2027-02-26','2027-02-27'].map((date,n)=>({...cliff,id:'adjacent-'+n,date,
    opponent:'Dream City Christian',state:'pre',schoolScore:undefined,opponentScore:undefined}));
  assert.deepEqual(publish(null,pair,assert.fail),pair);
  const previous={schools:[entry([iowa,faith,cliff],at),entry([baylor],at)]};
  const calls=[];
  const result=await collect({previous,now:at,postgameOnly:true,schoolIds:[veritas],fetchText:async url=>{
    calls.push(url);throw Error('offline');
  }});
  assert.equal(calls.filter(url=>url===NIKE_FIXTURES).length,1);
  assert.equal(result.schoolChecks[veritas].status,'source_error');
  for(const school of previous.schools) assert.deepEqual(result.schools.find(s=>s.schoolId===school.schoolId),school);
  assert.equal(dueSchools(result,at).has(veritas),false);
});

test('full collection uses a single shared Nike listing and keeps the original player under the right key',async()=>{
  const games=[iowa,faith].map((g,n)=>({
    id:g.id.slice(5),seasonId:NIKE_SEASON,seasonName:'2026-27',date:g.date,timeZone:g.timeZone,
    localTime:g.localTime+':00',time:g.date+(n?'T21:00:00Z':'T20:00:00Z'),status:'final',venue:g.location,
    a:{id:'57ecec1a-9f83-57da-afc4-81d96c01e74c',name:'Veritas Academy',score:g.schoolScore},
    b:{id:'fd71ab7c-fff3-4287-af3a-9a61cbe4e9f'+n,name:g.opponent,score:g.opponentScore}
  }));
  const calls=[];
  const result=await collect({previous:{schools:[entry([legacy,faith])]},now,fetchText:async url=>{
    calls.push(url);
    if (url===NIKE_FIXTURES)return JSON.stringify({defaultSeason:NIKE_SEASON,games});
    throw Error('offline');
  }});
  assert.equal(calls.filter(url=>url===NIKE_FIXTURES).length,1);
  assert.equal(calls.filter(url=>url.startsWith(NIKE_BOX_PREFIX)).length,0);
  const school=result.schools.find(s=>s.schoolId===veritas);
  assert.equal(school.fetchedAt,now.toISOString());
  assert.deepEqual(school.games.filter(g=>g.date===iowa.date||g.date===faith.date),[{...legacy,id:iowa.id},faith]);
});

test('a successful targeted rekey transfers the single attempt to the correct day only',async()=>{
  const at=new Date('2026-11-24T08:00:00Z');
  const old={...iowa,id:legacy.id};
  const previous={schools:[entry([old],at)]};
  const game={id:iowa.sourceNativeId.slice(5),seasonId:NIKE_SEASON,seasonName:'2026-27',date:iowa.date,
    localTime:'13:00:00',timeZone:iowa.timeZone,time:iowa.date+'T20:00:00Z',status:'final',hasBox:true,
    a:{id:'57ecec1a-9f83-57da-afc4-81d96c01e74c',name:'Veritas Academy',score:80},
    b:{id:'fd71ab7c-fff3-4287-af3a-9a61cbe4e9f7',name:iowa.opponent,score:50}};
  const calls=[];
  const result=await collect({previous,now:at,postgameOnly:true,schoolIds:[veritas],fetchText:async url=>{
    calls.push(url);
    if (url===NIKE_FIXTURES)return JSON.stringify({defaultSeason:NIKE_SEASON,games:[game]});
    throw Error('offline');
  }});
  assert.equal(calls.filter(url=>url===legacy.sourceUrl).length,1);
  assert.equal(result.schools[0].games[0].id,iowa.id);
  assert.deepEqual(result.postgameChecks,{[veritas+':'+iowa.id]:{attempts:1,
    startsAt:'2026-11-23 20:00:00',sourceDate:iowa.date,lastCheckedAt:at.toISOString()}});
  assert.equal(await collect({previous:result,now:at,postgameOnly:true,fetchText:assert.fail}),result);
});
