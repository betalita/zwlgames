'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {collect}=require('./high-school-collector.cjs');
const {parseIolani,url}=require('./high-school-lib/high-school-iolani');
const {normalizeRecord}=require('./high-school-lib/high-school-records');
const {fillPrepSchedule}=require('./high-school-lib/high-school-result-sources');
const html=fs.readFileSync(__dirname+'/fixtures/iolani-2026.html','utf8');
const now=new Date('2026-12-20T08:00:00Z');

test('Hawaii bracket uses prior IDs, Beijing dates, and excludes unresolved opponents',()=>{
 const games=parseIolani(html,now);
 assert.equal(games.length,4);
 assert.deepEqual(games.slice(0,2).map(g=>[g.id,g.schoolScore,g.opponentScore]),[
  ['seed2027-wasatch-iolani-kahuku',77,46],['iolani-bella-vista-saint-louis',66,28]]);
 const game=normalizeRecord(games[2]);
 assert.deepEqual([game.dateKey,game.startsAt,game.state],['2026-12-20','2026-12-20 01:30:00','pre']);
 assert.equal(parseIolani(html,new Date('2026-12-17')).some(g=>g.state==='post'),false);
 assert.throws(()=>parseIolani(html.replace('2026 BOYS','2025 BOYS'),now));
 assert.throws(()=>parseIolani(html.replace('Game 13','Game 12'),now));
 const final=parseIolani(html.replace(' W24 ',' Wasatch, UT ').replace(' W23 ',' CIA Bella Vista, AZ '),now);
 assert.equal(final.length,5);
 assert.equal(normalizeRecord(final.at(-1)).players.length,2);
});

test('shared source fetched once, later round discovered by probe and retained on outage',async()=>{
 let calls=0, page=html;
 const fetchText=async u=>{
  if(u===url&&page){calls++;return page;}
  if(u.includes('basketball.wasatchacademy.org'))return '2026-27-Schedule.pdf';
  throw Error('offline');
 };
 let previous=await collect({now,fetchText});
 assert.equal(calls,1);
 page=html.replace(' W13 ',' Wasatch, UT ').replace(' W14 ',' Father Judge, PA ');
 for(const hour of [9,16]){
  previous=await collect({previous,now:new Date(now.getTime()+(hour-8)*3600000),fetchText,
   postgameOnly:true,schoolIds:['wasatch-national']});
  const games=previous.schools.find(s=>s.schoolId==='wasatch-national').games;
  assert.equal(games.filter(g=>g.id==='iolani-2026-game-24').length,1);
  page=null;
 }
});

test('NEPrep supplements missing dates only, binds team, handles explicit final and repeat refresh',async()=>{
 const header='<h1>Phelps School National (PA)</h1><a href="/team/261681">2026-2027</a>';
 const schedule=header+'<tr eid="10054514">'+['Sat','December 19, 2026','1:00 PM','','Game','Life Center','vs. ANC'].map(t=>'<td>'+t+'</td>').join('')+'</tr>';
 const games=header+'<div class="box"><h1>Dec</h1><h1>19</h1><h2>vs. ANC</h2><p>Final</p><h3>68 - 43 (W)</h3></div>';
 const run=(id,base,previous=[])=>fillPrepSchedule(id,base,previous,async u=>u.endsWith('games')?games:schedule,()=>{});
 const rows=await run('phelps-national',null);
 assert.equal(rows[0].schoolScore,68);
 assert.equal(rows[0].localTime,'13:00');
 assert.deepEqual(await run('phelps-national',null,rows),rows);
 assert.deepEqual(await run('peddie-varsity',[]),[]);
 const school=[{date:'2026-12-19',id:'school'}];
 assert.deepEqual(await run('phelps-national',school),school);
});

test('first discovery checks archived report, later official refresh keeps evidence',async()=>{
 const {DAILY_ARCHIVE}=require('./high-school-media.cjs');
 const title='【留洋日报】张懿赵杰', tid='644748032';
 const thread={tid,title,authorId:'94610075',fid:'5073',url:'/'+tid+'.html',status:0,visibleRange:'ALL_SEE',createdAt:1797598807000,
  content:'<p>张懿赵杰（美高 Wasatch Academy）</p><p>对手：Kahuku High School（中立）</p><p>赛果：77-46 胜</p><p>数据：20分3板2断</p>'};
 let available=true;
 const fetchText=async u=>{
  if(u===url)return html;
  if(u===DAILY_ARCHIVE&&available)return '<li class="bbs-sl-web-post-body"><a href="'+thread.url+'" class="p-title">'+title+
   '</a><div class="post-auth"><a href="https://my.hupu.com/83237014757098">作者</a></div></li>';
  if(u==='https://bbs.hupu.com'+thread.url)return '<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{detail:{thread}}}})+'</script>';
  throw Error('offline');
 };
 let previous;
 for(const round of [1,2]){
  previous=await collect({previous,now,fetchText});
  const row=previous.schools.find(s=>s.schoolId==='wasatch-national').games.find(g=>g.id.endsWith('kahuku'));
  assert.equal(row.evidence.sourceUrl,'https://bbs.hupu.com'+thread.url);
  assert.deepEqual(normalizeRecord(row).players[0].stats,{PTS:'20',REB:'3',STL:'2'});
  available=false;
 }
});

test('reviewed opening report requires the matching official final even if feeds are unavailable',async()=>{
 for(const [score,expected] of [['77','20'],['76',undefined]]){
  const result=await collect({now,fetchText:async u=>{
   if(u===url)return html.replace('>77<','>'+score+'<');
   throw Error('offline');
  }});
  const row=result.schools.find(s=>s.schoolId==='wasatch-national').games.find(g=>g.id.endsWith('kahuku'));
  assert.equal(row.players?.[0].stats.PTS,expected);
  assert.equal(row.sourceUrl,url);
 }
});
