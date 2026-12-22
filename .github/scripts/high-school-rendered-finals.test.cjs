'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {MAXPREPS,parseMaxPreps,mergeSchedules}=require('./high-school-lib/high-school-external');
const {SCHOOLS}=require('./high-school-lib/high-school-roster');
const {normalizeRecord}=require('./high-school-lib/high-school-records');
const now=new Date('2026-12-22T12:00:00Z');

// Synthetic 26-27 markup. The displayed name, registered team link, season,
// class and existing fixture all have to agree independently.
for (const [id,mascot,location] of [
 ['providence-tn-varsity','LIONS','Murfreesboro, TN'],
 ['veritas-national','Titans','Ontario, CA'],
]) {
 const {name,url}=MAXPREPS[id];
 const anchor={id:'verified-fixture',schoolId:id,date:'2026-12-19',opponent:'Known Prep',venue:'neutral',season:2027,
  state:'pre',localTime:'17:00',timeZone:'America/Chicago',sourceUrl:SCHOOLS[id].url};
 const row='<tr><td><a href="/ca/basketball/game/known/12-19-2026/?c=505ed590-6d32-467e-8edd-24313b2c14aa">12/19</a></td>'+
  '<td><span class="name">Known Prep</span></td><td>W 62-51</td></tr>';
 const page='<title>Schedule - '+name+' '+mascot+' ('+location+') Basketball 26-27</title>'+
  '<link rel="canonical" href="'+url+'"><a href="'+new URL(url).pathname.replace(/schedule\/$/,'')+'">'+
  name+' '+mascot+' Varsity Boys Basketball '+location+' 4 Followers</a>'+
  '<h1>'+name+' Basketball Schedule</h1><span>2026-27</span>'+
  '<table><thead><tr><th>Date/Time</th><th>Opponent</th><th>Result</th></tr></thead>'+row+'</table>';
 const parse=(html,known=[anchor])=>parseMaxPreps(id,html,url,{known,now});
 test(id+' accepts only the known final from a verified rendered team page',()=>{
  const output=parse(page);
  assert.equal(output.length,1);
  const [merged]=mergeSchedules([anchor],output);
  assert.deepEqual([merged.id,merged.schoolScore,merged.opponentScore,merged.localTime],[anchor.id,62,51,'17:00']);
  assert.equal(normalizeRecord(merged).eventId,normalizeRecord(anchor).eventId);
  assert.deepEqual(parse(page,[]),[]);
  assert.deepEqual(parse(page,[anchor,{...anchor,id:'other'}]),[]);
  assert.deepEqual(parse(page.replace(row,row+row.replace('W 62-51','Preview Game'))),[]);
  assert.deepEqual(parse(page.replace('W 62-51','Preview Game')),[]);
  assert.deepEqual(parse(page.replace('Known Prep','Another Prep')),[]);
  assert.deepEqual(parse(page.replace('W 62-51','W 62-51</td><td>Halftime')),[]);
  assert.deepEqual(parseMaxPreps(id,page,url,{known:[anchor],now:new Date('2026-12-19T22:00:00Z')}),[]);
 });
 test(id+' fails closed for mismatched class, season, registered URL, metadata or score link',()=>{
  for(const bad of [
   page.replace('Varsity Boys','Junior Varsity Boys'),page.replace('Varsity Boys','Varsity Girls'),
   page.replace('2026-27','2025-26'),page.replace('26-27</title>','25-26</title>'),
   page.replace(url,url+'other/'),page.replace('href="/ca/basketball','href="https://other.invalid/ca/basketball'),
   '<script id="__NEXT_DATA__">{"props":{"pageProps":{"teamContext":{"data":{"level":"JV"}}}}}</script>'+page
  ])assert.throws(()=>parse(bad),/identity|source URL|mismatch/);
 });
}
