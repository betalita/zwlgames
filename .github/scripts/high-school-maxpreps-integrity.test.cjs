'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { MAXPREPS, WASATCH_MAXPREPS, parseMaxPreps, mergeSchedules } = require('./high-school-lib/high-school-external');
const { applyFinals } = require('./high-school-lib/high-school-result-sources');

const id='veritas-national', now=new Date('2026-12-22T12:00:00Z');
const match={ id:'local',schoolId:id,date:'2026-12-19',opponent:'Known Prep',venue:'neutral',
  season:2027,state:'pre',localTime:'17:00',timeZone:'America/Chicago' };
const one='505ed590-6d32-467e-8edd-24313b2c14aa', two='505ed590-6d32-467e-8edd-24313b2c14bb';
const row='<tr><td><a href="/ca/basketball/game/known/12-19-2026/?c='+one+'">12/19</a></td>'+
  '<td><span class="name">Known Prep</span></td><td>W 62-51</td></tr>';
const { url }=MAXPREPS[id];
const page='<title>Schedule - Veritas Academy Titans (Ontario, CA) Basketball 26-27</title>'+
  '<link rel="canonical" href="'+url+'"><a href="'+new URL(url).pathname.replace(/schedule\/$/,'')+'">'+
  'Veritas Academy Titans Varsity Boys Basketball Ontario, CA</a>'+
  '<h1>Veritas Academy Basketball Schedule</h1><span>2026-27</span>'+
  '<table><thead><tr><th>Date/Time</th><th>Opponent</th><th>Result</th></tr></thead>'+row+'</table>';
const parse=html=>parseMaxPreps(id,html,url,{known:[match],now});

test('an interim table row or nested status must not supply a MaxPreps final',()=>{
  for(const html of [
    page.replace(row,row.replace('<tr>', '<tr data-status="Halftime">')),
    page.replace('W 62-51','<span data-game-status="in_progress">W 62-51</span>'),
    page.replace('W 62-51','<span aria-label="Scheduled">W 62-51</span>'),
    page.replace(row,row.replace('<tr>', '<tr data-live="true">')),
    page.replace(row,row.replace('<tr>', '<tr data-final="false">')),
    page.replace(row,row.replace('<tr>', '<tr data-result-status="not_final">')),
    page.replace(row,row.replace('<tr>', '<tr data-status=Halftime>')),
    page.replace('W 62-51','W 62-51</td><td>3rd quarter'),
  ]) assert.deepEqual(parse(html),[]);
  assert.equal(parse(page.replace(row,row.replace('<tr>', '<tr data-live="false" data-status="Final">')))[0].schoolScore,62);
});

test('rendered results need an unambiguous header, game link and consistent displayed date',()=>{
  for(const html of [
    page.replace('Result','Predicted Result'), page.replace('Result','Result</th><th>Result'),
    page.replace('Opponent','Projected Opponent'),
    page.replace('>12/19<','>12/09<'), page.replace('>12/19<','>12/19/2025<'),
    page.replace('href="/ca/basketball','href="/other" data-href="/ca/basketball'),
    page.replace('href="/ca/basketball','data-href="/ca/basketball'),
    page.replace('href="/ca/basketball','href="/other" href="/ca/basketball'),
    page.replace('href="/ca/basketball','href="/other" title=\' href="/ca/basketball').replace('">12/19','"\'>12/19'),
    page.replace('/ca/basketball/game/', '/ca/girls/jv/basketball/game/'),
    page.replace('/ca/basketball/game/', '/jv/basketball/game/'),
    page.replace('/ca/basketball/game/', '/ca/basketball/game/junior-varsity/'),
  ]) assert.deepEqual(parse(html),[]);
});

test('a recognized alias in a second fixture invalidates the rendered score on either side',()=>{
  const schoolId='providence-tn-varsity', source=MAXPREPS[schoolId].url;
  const html=page.replaceAll('Veritas Academy','Providence Christian Academy').replaceAll('Titans','LIONS')
    .replaceAll('Ontario, CA','Murfreesboro, TN').replaceAll('/ca/ontario/veritas-academy-titans/', '/tn/murfreesboro/providence-christian-academy-lions/');
  const ref=row.replace('Known Prep','MBA');
  const preview=row.replace('Known Prep','Montgomery Bell Academy').replace('W 62-51','Preview Game').replace(one,two);
  const fixture={...match,schoolId,opponent:'MBA'};
  const read=(cards,known)=>parseMaxPreps(schoolId,html.replace(row,cards),source,{now,known});
  assert.equal(read(ref,[fixture]).length,1);
  assert.deepEqual(read(ref+preview,[fixture]),[]);
  assert.deepEqual(read(ref,[fixture,{...fixture,id:'other',opponent:'Montgomery Bell Academy'}]),[]);
});

test('Wasatch checks IDs and all opponent aliases before discarding a second unscored game',()=>{
  const wasatch='wasatch-national', game={...match,schoolId:wasatch,opponent:'Faith Family'};
  const source=WASATCH_MAXPREPS.url;
  const html=page.replaceAll('Veritas Academy','Wasatch Academy').replaceAll('Titans','Tigers')
    .replaceAll('Ontario, CA','Mt. Pleasant, UT').replaceAll('/ca/ontario/veritas-academy-titans/', '/ut/mt-pleasant/wasatch-academy-tigers/');
  const ref=row.replace('Known Prep','Faith Family');
  for(const other of [
    row.replace('Known Prep','Different opponent'),
    row.replace('Known Prep','Oak Cliff Faith Family Academy').replace('W 62-51','Preview Game').replace(one,two),
  ]){
    const parsed=parseMaxPreps(wasatch,html.replace(row,ref+other),source);
    assert.equal(applyFinals(wasatch,[game],parsed.filter(g=>g.state==='post'),{now}).updated,0);
  }
});

test('a local ID cannot hide a disagreeing MaxPreps link and rejected rows never count as accepted',()=>{
  const [score]=parse(page);
  const saved={...match,sourceUrl:score.sourceUrl.replace(one,two)};
  const seen=[], warnings=[];
  const options={onAccepted:row=>seen.push(row),onConflict:message=>warnings.push(message)};
  assert.deepEqual(mergeSchedules([saved],[score],options),[saved]);
  assert.equal(warnings.length,1);
  assert.deepEqual(seen,[]);
  const next={...score,id:'mp-'+two,sourceUrl:saved.sourceUrl};
  assert.equal(mergeSchedules([saved],[score,next],options)[0].schoolScore,62);
  assert.deepEqual(seen,[next]);
});
