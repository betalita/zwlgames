'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {parseMediaPage} = require('./high-school-media.cjs');
const {inspectMediaResult} = require('./high-school-lib/high-school-media-evidence');

test('keep whole sections for the tracked player in long roundups, including conflicting duplicates', () => {
  const record={schoolId:'notre-dame-prep-ny', id:'neprep-9752703',season:2027,date:'2026-12-27',
    opponent:'Example Academy (OH)', venue:'unknown', state:'post', schoolScore:73, opponentScore:87,
    sourceUrl:'https://www.neprepbasketball.net/team/272487/games'};
  const section=name=>'<p>'+name+'（美高 Notre Dame Prep (NY)）</p><p>对手：Example Academy (OH)（中立）</p>'+
    '<p>赛果：73-87 负</p><p>数据：12分6板</p>';
  const parse=content=>{
    const thread={url:'/641234567.html',tid:'641234567',status:0,visibleRange:'ALL_SEE',authorId:'94610075',
      fid:'5073',createdAt:Date.parse('2026-12-28T04:00:00.000Z'),title:'【留洋日报】美高',content};
    const body=JSON.stringify({props:{pageProps:{detail:{thread}}}});
    return parseMediaPage('<script id="__NEXT_DATA__">'+body+'</script>','https://bbs.hupu.com'+thread.url,['张子一']);
  };
  const page=section('其他').repeat(5)+section('张子一')+section('其他');
  const e=parse(page);
  assert.equal(e.paragraphs.length,4);
  assert.equal(inspectMediaResult(e,[record]).result.players[0].stats.PTS,'12');
  const duplicate=parse(page+section('张子一').replace('12分','13分'));
  assert.equal(duplicate.paragraphs.length,8);
  assert.equal(inspectMediaResult(duplicate,[record]).result,null);
  assert.equal(parse(section('其他')),null);
});

test('a daily stats update never represents a complete NEPrep schedule refresh', async () => {
  const {collect}=require('./high-school-collector.cjs');
  const schoolId='notre-dame-prep-ny';
  const row={schoolId,id:'neprep-9752703',sourceNativeId:'neprep-9752703',season:2027,date:'2026-12-27',
    opponent:'Example Academy (OH)',venue:'unknown',state:'post',schoolScore:73,opponentScore:87,
    sourceUrl:'https://www.neprepbasketball.net/team/272487/games'};
  const now=new Date('2026-12-28T14:10:00.000Z'),fetchedAt='2026-12-28T08:02:00.000Z';
  const previous={schools:[{schoolId,games:[row],mode:'automatic',fetchedAt}],postgameChecks:{
    [schoolId+':'+row.id]:{startsAt:'2026-12-27 12:00:00',sourceDate:row.date,attempts:2,lastCheckedAt:fetchedAt}}};
  const thread={url:'/641234567.html',tid:'641234567',status:0,visibleRange:'ALL_SEE',authorId:'94610075',
    topicId:'764',author:{puid:'94610075'},fid:'5073',createdAt:Date.parse('2026-12-28T12:00:00.000Z'),
    title:'【留洋日报】美高',content:'<p>张子一（美高 Notre Dame Prep (NY)）</p><p>对手：Example Academy (OH)（中立）</p>'+
      '<p>赛果：73-87 负</p><p>数据：12分6板</p>'};
  const listing='<script>window.$$data='+JSON.stringify({topic:{threads:{list:[thread]}}})+'</script>';
  const article='<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{detail:{thread}}}})+'</script>';
  const reads=[];
  const result=await collect({now,previous,postgameOnly:true,fetchText:async url=>{
    reads.push(url);
    if(url==='https://bbs.hupu.com/764')return listing;
    if(url==='https://bbs.hupu.com'+thread.url)return article;
    throw Error('offline');
  }});
  assert.equal(reads.some(url=>url.includes('neprepbasketball.net')),false);
  assert.equal(result.schools[0].games[0].players[0].stats.PTS,'12');
  assert.equal(result.schools[0].fetchedAt,now.toISOString());
  assert.deepEqual(result.schoolChecks[schoolId],{attemptedAt:now.toISOString(),status:'ok',partialSchedule:true});

  const {DAILY_PAGES,ZHIBO_ARCHIVE}=require('./high-school-media.cjs');
  assert.ok(!reads.some(url=>DAILY_PAGES.includes(url)));
  const archived=[];
  const full=await collect({now:new Date(+now+86400000),previous,fetchText:async url=>{
    archived.push(url);
    if(DAILY_PAGES.includes(url))return listing;
    if(url==='https://bbs.hupu.com'+thread.url)return article;
    throw Error('offline');
  }});
  assert.equal(archived.filter(url=>DAILY_PAGES.includes(url)).length,1);
  assert.ok(!archived.includes(ZHIBO_ARCHIVE));
  assert.equal(full.schools.find(s=>s.schoolId===schoolId).games[0].players[0].stats.PTS,'12');
  assert.equal(full.schoolChecks[schoolId].partialSchedule,true);
});

test('an official tipoff rechecks date-only daily evidence without blocking the rest of the school',()=>{
  const {publishSchool}=require('./high-school-collector.cjs');
  const schoolId='notre-dame-prep-ny', now=new Date('2026-12-28T09:00:00.000Z');
  const row={schoolId,id:'neprep-9752703',sourceNativeId:'neprep-9752703',season:2027,date:'2026-12-27',
    opponent:'Example Academy (OH)',venue:'unknown',state:'post',schoolScore:73,opponentScore:87,
    sourceUrl:'https://www.neprepbasketball.net/team/272487/games'};
  const future={schoolId,id:'neprep-9752704',sourceNativeId:'neprep-9752704',season:2027,date:'2027-01-02',
    opponent:'Another School',venue:'unknown',state:'pre',sourceUrl:'https://www.neprepbasketball.net/team/272487/schedule'};
  const paragraphs=['张子一（美高 Notre Dame Prep (NY)）','对手：Example Academy (OH)（中立）','赛果：73-87 负','数据：12分6板'];
  const article={sourceUrl:'https://bbs.hupu.com/641234567.html',title:'【留洋日报】美高',publisher:'94610075',board:'5073',
    publishedAt:'2026-12-28T00:00:00.000Z',paragraphs,bodyHash:require('node:crypto').createHash('sha256').update(paragraphs.join('\n')).digest('hex')};
  const daily=inspectMediaResult(article,[row],now).result;
  const previous=publishSchool(null,{schoolId,games:[daily]},now);
  const alerts=[];
  const refresh=localTime=>publishSchool(previous,{schoolId,games:[{...row,localTime,timeZone:'America/New_York'},future]},
    new Date(+now+3600000),(game,message)=>alerts.push([game.id,message]));
  assert.deepEqual(refresh('17:00').games[0].players,daily.players);
  assert.equal(alerts.length,0);
  const [updated,next]=refresh('20:00').games;
  assert.equal(updated.localTime,'20:00');
  assert.equal(updated.schoolScore,73);
  assert.ok(!updated.evidence&&!updated.players?.length);
  assert.deepEqual(next,future);
  assert.deepEqual(alerts.map(([id])=>id),[row.id]);
  const mixed=inspectMediaResult(article,[{...row,players:[{playerId:'zhangziyi',stats:{AST:'3'}}]}],now).result;
  const corrected=publishSchool({schoolId,games:[mixed]},{schoolId,games:[{...row,localTime:'20:00',timeZone:'America/New_York'}]},now);
  assert.deepEqual(corrected.games[0].players,[{playerId:'zhangziyi',stats:{AST:'3'},statSources:{AST:row.sourceUrl}}]);
});
