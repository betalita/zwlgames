'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { collect, publishSchool } = require('./high-school-collector.cjs');
const { parseMediaListing, DAILY_ARCHIVE } = require('./high-school-media.cjs');
const { normalizeRecord } = require('./high-school-lib/high-school-records');
const { url } = require('./high-school-lib/high-school-iolani');
const schoolId = 'wasatch-national';
const quarter = { id:'iolani-2026-game-13', schoolId, season:2027, date:'2026-12-19', localTime:'15:30',
  timeZone:'Pacific/Honolulu', opponent:'Southridge', venue:'neutral', state:'post', sourceUrl:url,
  schoolScore:63, opponentScore:36, players:[] };
const semi = { ...quarter, id:'iolani-2026-game-24', date:'2026-12-21', localTime:'20:00',
  opponent:'Father Judge', schoolScore:47, opponentScore:38 };
const now = new Date('2026-12-23T01:30:00Z');
const entry = games => ({ schoolId, mode:'automatic', fetchedAt:'2026-12-23T01:00:00.000Z', games });
const archive='https://news.zhibo8.com/nba/more.htm?label=CBA';
const thread={tid:'644799029',topicId:'764',url:'/644799029.html',title:'【留洋日报】王俊杰轻松打卡 黄秋实迎来爆发',
  author:{puid:'94610075'},createdAt:1797771607000};
const listing = list=>'<script>window.$$data='+JSON.stringify({topic:{threads:{list}}})+'</script>';

test('date-scoped daily index finds a player omitted from the title and rejects wrong days and authors',()=>{
 const list=[thread,{...thread,tid:'644799030',url:'/644799030.html',author:{puid:'other'}},
  {...thread,tid:'644799031',url:'/644799031.html',createdAt:thread.createdAt+86400000},
  {...thread,url:'https://evil.example/644799029.html'},{...thread,tid:'644799033',url:'/644799033.html',topicId:'24'}];
 assert.deepEqual(parseMediaListing(listing(list),['张懿赵杰'],DAILY_ARCHIVE,new Set(['2026-12-20'])),
  [{url:'https://bbs.hupu.com/644799029.html',title:thread.title}]);
 assert.deepEqual(parseMediaListing(listing(list),['张懿赵杰'],DAILY_ARCHIVE,new Set()),[]);
});

test('two archived daily sections fill only matched official finals without another request or a freshness loop',async()=>{
 const previous={schools:[entry([quarter,semi])]};
 const calls=[];
 const fetchText=async endpoint=>{calls.push(endpoint);if(endpoint===DAILY_ARCHIVE)return '<html></html>';throw Error('offline');};
 const result=await collect({previous,now,postgameOnly:true,fetchText});
 const games=result.schools[0].games;
 assert.deepEqual(games.map(g=>normalizeRecord(g).players[0].stats?.PTS),['16','17']);
 assert.deepEqual(games.map(g=>g.sourceUrl),[url,url]);
 assert.equal(games[1].players[0].stats.TO,undefined);
 assert.ok(!calls.includes(archive));
 assert.equal(calls.filter(u=>u===DAILY_ARCHIVE).length,1);
 const count=calls.length;
 assert.equal(await collect({previous:result,now,postgameOnly:true,fetchText}),result);
 assert.equal(calls.length,count);
 const later=await collect({previous:result,now:new Date(+now+86400000),postgameOnly:true,fetchText});
 assert.deepEqual(later.schools[0],result.schools[0]);
 const changed=await collect({previous:{schools:[entry([{...quarter,schoolScore:62},{...semi,opponent:'Father Judge JV'}])]},
   now,postgameOnly:true,fetchText});
 assert.deepEqual(changed.schools[0].games.map(g=>g.players),[[],[]]);
});

test('full discovery shares a single Zhibo archive and still caps details and checks the named player',async()=>{
 const calls=[], article='https://news.zhibo8.com/nba/2026-12-20/6b27958b8a18anative.htm';
 const other={...quarter,id:'same-opponent-other-event',sourceUrl:'https://www.basketball.wasatchacademy.org/schedule'};
 const previous={schools:[entry([other]),{...entry([]),schoolId:'bella-vista',games:[{...other,schoolId:'bella-vista',
   id:'bella',sourceUrl:'https://www.bellavistaathletics.com/'}]}]};
 const result=await collect({previous,now,fetchText:async endpoint=>{
  calls.push(endpoint);
  if(endpoint===archive)return '<a href="'+article+'">张懿赵杰砍16分</a><a href="'+article.replace('18a','18b')+'">张懿赵杰表现</a>';
  if(endpoint===article)return '<h1>张懿赵杰砍16分</h1><span class="createtime">2026-12-20 16:56:35</span>'+
   '<div id="signals"><p>瓦萨奇学院63-36击败南岭高中。</p><p>效力于瓦萨奇学院的中国小将张懿赵杰10投6中，三分5中2、罚球4中2，得到16分4篮板2助攻1抢断1盖帽，出现了2次失误。</p></div>';
  throw Error('offline');
 }});
 assert.equal(calls.filter(u=>u===archive).length,1);
 assert.deepEqual(calls.filter(u=>u.includes('/nba/2026-')),[article]);
 const saved=result.schools.find(s=>s.schoolId===schoolId).games.find(g=>g.id===other.id);
 assert.equal(saved.players[0].stats.TO,'2');
 assert.equal(saved.players[0].statSources.PTS,article);
});

test('rotating equivalent reports keep one reproducible article and do not churn snapshot content',()=>{
 const {inspectMediaResult}=require('./high-school-lib/high-school-media-evidence');
 const {parseMediaPage}=require('./high-school-media.cjs');
 const reports=require('./high-school-lib/tournament-2026-reports.json');
 const prior=inspectMediaResult(reports[quarter.id],[quarter]).result;
 const page='<h1>张懿赵杰得到16分</h1><span class="createtime">2026-12-20 16:56:35</span>'+
  '<div id="signals"><p>瓦萨奇学院63-36击败南岭高中。</p><p>效力于瓦萨奇学院的中国小将张懿赵杰10投6中，三分5中2、罚球4中2，得到16分4篮板2助攻1抢断1盖帽，出现了2次失误。</p></div>';
 const report=body=>parseMediaPage(body,'https://news.zhibo8.com/nba/2026-12-20/6b27958b8a18anative.htm');
 const same=inspectMediaResult(report(page),[prior]).result;
 assert.deepEqual(same,prior);
 const fresh=inspectMediaResult(report(page),[quarter]).result;
 assert.deepEqual(publishSchool(entry([prior]),entry([fresh]),now).games,[prior]);
 const more=inspectMediaResult(report(page.replace('出现了2次失误','2次失误3次犯规')),[prior]).result;
 assert.equal(normalizeRecord(more).players[0].stats.PF,'3');
 assert.deepEqual(new Set(Object.values(more.players[0].statSources)),new Set([more.evidence.sourceUrl]));
 assert.deepEqual(publishSchool(entry([more]),entry([prior]),now).games,[more]);
 assert.deepEqual(inspectMediaResult(report(page.replace('出现了2次失误','3次犯规')),[prior]).result,prior);
});

test('Veritas gets the two archived sections from its organizer slate, with no new postgame index',async()=>{
 const schoolId='veritas-national';
 const sourceUrl='https://basketball.exposureevents.com/281700/veritas-academy-eybl-ca/documents/schedulestandingsbrackets?divisionteamid=5675050';
 const games=[{...quarter,id:'tarkanian-44055249',schoolId,sourceUrl,date:'2026-12-16',timeZone:'America/Los_Angeles',
    localTime:'18:20',opponent:'Dynamic Prep',schoolScore:32,opponentScore:54},
   {...quarter,id:'tarkanian-44055276',schoolId,sourceUrl,date:'2026-12-17',timeZone:'America/Los_Angeles',
    localTime:'17:00',opponent:'Iowa United Black',schoolScore:49,opponentScore:54}];
 const calls=[];
 const snapshot=await collect({previous:{schools:[{...entry(games),schoolId}]},postgameOnly:true,now,
   fetchText:async u=>{calls.push(u);if(u==='https://bbs.hupu.com/764')return '';throw Error('offline');}});
 const rows=snapshot.schools[0].games.map(g=>normalizeRecord(g).players[0]);
 assert.equal(rows[0].stats?.REB,'2');
 assert.equal(rows[0].stats.PTS,undefined);
 assert.equal(rows[1].stats.PTS,'6');
 assert.ok(!calls.includes(archive)&&!calls.includes(DAILY_ARCHIVE));
});

test('full runs rotate only one shared older Hupu page and respect denied archive cooldowns',async()=>{
 const visited=new Set();
 for(let hour=0;hour<48;hour+=12) {
  const calls=[];
  const at=new Date(+now+hour*3600000);
  const previous={schools:[{...entry([semi]),fetchedAt:at.toISOString()}]};
  const snap=await collect({previous,now:at,fetchText:async u=>{
   calls.push(u);throw Error('HTTP 429');
  }});
  const pages=calls.filter(u=>u.startsWith('https://bbs.hupu.com/764-'));
  assert.equal(pages.length,1);
  visited.add(pages[0]);
  assert.equal(snap.sourceBackoff['zhibo8-archive'].status,429);
  const retry=[];
  await collect({previous:snap,now:new Date(+at+60000),fetchText:async u=>{retry.push(u);throw Error('HTTP 429');}});
  assert.ok(!retry.includes(archive)&&!retry.includes(pages[0]));
 }
 assert.deepEqual([...visited].sort(),[2,3,4,5].map(n=>'https://bbs.hupu.com/764-'+n));
});

test('an archive replay alone cannot refresh a failed source check',async()=>{
 const previous={schools:[entry([quarter])]};
 const snap=await collect({previous,now,postgameOnly:true,fetchText:async()=>{throw Error('offline');}});
 assert.deepEqual(snap.schools,previous.schools);
 assert.equal(snap.schoolChecks[schoolId].status,'source_error');
});

test('media replay keeps independently verified official fields from the new snapshot',()=>{
 const {inspectMediaResult}=require('./high-school-lib/high-school-media-evidence');
 const reports=require('./high-school-lib/tournament-2026-reports.json');
 const prior=inspectMediaResult(reports[quarter.id],[quarter]).result;
 const update=structuredClone(prior);
 update.players[0].stats.MIN='21:30';
 update.players[0].statSources.MIN=url;
 const saved=publishSchool(entry([prior]),entry([update]),now).games[0];
 assert.equal(normalizeRecord(saved).players[0].stats.MIN,'21:30');
 assert.equal(saved.players[0].statSources.MIN,url);
 assert.equal(saved.players[0].statSources.REB,prior.evidence.sourceUrl);
});
