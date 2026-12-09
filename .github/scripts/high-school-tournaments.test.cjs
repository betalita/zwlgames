'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { collect } = require('./high-school-collector.cjs');

const zeroGravity = 'https://basketball.exposureevents.com/282877/notre-dame-prep-ny/documents/schedulestandingsbrackets?divisionteamid=5696073&divisionid=1563511';
const basketBull = 'https://basketball.exposureevents.com/272953/notre-dame-ny/documents/schedulestandingsbrackets?divisionteamid=5626819&divisionid=1461272';
const tarkanian = 'https://basketball.exposureevents.com/281700/veritas-academy-eybl-ca/documents/schedulestandingsbrackets?divisionteamid=5675050';
const notreDame = 'notre-dame-prep-ny';
const veritas = 'veritas-national';
const report = (url,title,sides,rows) => `<title>${title}</title><link href="${url.split('?')[0]}" rel="canonical">` +
 '<table class="division-schedule mb-5"><tr class="header">' +
 ['Date','Time','Venue','Court',...sides,'Score'].map(cell=>`<td>${cell}</td>`).join('') + '</tr><tbody>' +
 rows.map(([date,time,venue,first,second,score,winner])=>`<tr class="game"><td>${date}</td><td>${time}</td>` +
  `<td>${venue}</td><td>1</td><td class="${winner===1?'winner':''}">${first}</td>` +
  `<td class="${winner===2?'winner':''}">${second}</td><td class="score text-center">${score}</td></tr>`).join('') + '</tbody></table>';

test('the registered organizer replaces the reviewed conflicting NEPrep score and retains exact fixture identity', async () => {
 const now = new Date('2026-12-09T08:00:00Z');
 const old = {id:'neprep-9860994',sourceNativeId:'neprep-9860994',schoolId:notreDame,season:2027,date:'2026-12-04',
  localTime:'18:20',timeZone:'America/New_York',opponent:'CATS Academy National HS (MA)',venue:'neutral',state:'post',
  sourceUrl:'https://www.neprepbasketball.net/team/272487/games',schoolScore:50,opponentScore:91};
 const previous = {schools:[{schoolId:notreDame,mode:'automatic',fetchedAt:now.toISOString(),games:[old]}]};
 const body = report(zeroGravity,'2026 ZG Prep Classic',['Home','Away'],[
  ['Fri. 12/4','6:20 PM','DBBC','Notre Dame Prep (NY)','CATS Academy National (MA)','51 - 90',2],
  ['Sat. 12/5','6:00 PM','DBBC','Wilbraham &amp; Monson (MA)','Notre Dame Prep (NY)','64 - 58',1],
  ['Sun. 12/6','3:45 PM','DBBC','Notre Dame Prep (NY)','Darrow School (NY)','53 - 77',2]
 ]);
 const snapshot = await collect({now,previous,fetchText:async url=>{
  if(url === zeroGravity) return body;
  throw Error('source unavailable');
 }});
 const entry = snapshot.schools.find(row=>row.schoolId===notreDame);
 assert.deepEqual(entry.games.map(row=>[row.id,row.schoolScore,row.opponentScore]),[
  ['neprep-9860994',51,90],['neprep-9534476',58,64],['neprep-9752685',53,77]
 ]);
 assert.ok(entry.games.every(row=>row.sourceUrl===zeroGravity && !row.players?.length));
});

test('organizer schedule becomes eligible for postgame collection and only a winner-marked exact varsity score becomes final', async () => {
 const now = new Date('2026-12-09T08:00:00Z');
 const team = 'Veritas Academy EYBL, CA';
 const rows = [
  ['Tue. 12/15','2:20 PM','BG','Central Pointe, FL',team,'73 - 82',0],
  ['Wed. 12/16','6:20 PM','BG','Dynamic Prep, TX',team,'-',0],
  ['Thu. 12/17','5:00 PM','BG','Iowa United Black, IA',team,'-',0],
  ['Tue. 12/15','2:20 PM','BG','Central Pointe, FL','Veritas Academy National, CA','73 - 82',2]
 ];
 const basketRows = [
  ['Sat. 12/19','6:20 PM','USJ','Masters International Prep','Notre Dame (NY)','-',0],
  ['Sun. 12/20','1:15 PM','USJ','Notre Dame (NY)','St. Thomas More Prep','-',0]
 ];
 const fetchText = async url=>{
  if(url === tarkanian) return report(url,'Tarkanian Classic Prep',['Away','Home'],rows);
  if(url === basketBull) return report(url,'BasketBull HoopsFest 2026',['Away','Home'],basketRows);
  throw Error('source unavailable');
 };
 const previous = await collect({now,fetchText});
 const games = previous.schools.find(row=>row.schoolId===veritas)?.games || [];
 assert.equal(games.filter(row=>row.sourceUrl===tarkanian).length,3);
 assert.equal(games.find(row=>row.id==='tarkanian-44055224').state,'pre');
 assert.equal(previous.schools.find(row=>row.schoolId===notreDame).games.filter(row=>row.sourceUrl===basketBull).length,2);
 rows[0][6] = 2;
 const snapshot = await collect({now:new Date('2026-12-16T00:21:00Z'),previous,postgameOnly:true,schoolIds:[veritas],fetchText});
 const result = snapshot.schools.find(row=>row.schoolId===veritas).games.find(row=>row.id==='tarkanian-44055224');
 assert.deepEqual([result.state,result.schoolScore,result.opponentScore,result.localTime],['post',82,73,'14:20']);
});
