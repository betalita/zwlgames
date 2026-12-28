'use strict';
const {createHash}=require('node:crypto');
const {SCHOOLS,KNOWN_HIGH_SCHOOL_PLAYERS,SEASON}=require('./high-school-roster');
const EXTRA_SCHOOLS={'palos-verdes-varsity':['Palos Verdes','Palos Verdes Sea Kings'],'wasatch-national':['瓦萨奇学院'],'bella-vista':['贝拉维斯塔预科学院','CIA Bella Vista'],'notre-dame-prep-ny':['Notre Dame Prep']};
const HUPU_SCHOOLS={'bella-vista':['Bella Vista'],'veritas-national':['Veritas Academy'],
 'providence-tn-varsity':['Providence Christian Academy','普罗维登斯基督学院'],
 'notre-dame-prep-ny':['纽约诺特丹预科','Notre Dame Prep (NY)'],
 'wasatch-national':['Wasatch Academy','瓦萨奇学院']};
// Aliases are reviewed against registered fixtures and the corresponding reports.
const OPPONENT_ALIASES={'Rolling Hills Prep':['若灵山预备学校'],'Elite Sports Academy':['精英体育学院'],'One Way Basketball Institute (FL)':['One Way Academy'],Pineview:['Pine View'],
 Southridge:['Southridge High School','南岭高中'],'St. Paul VI':['Paul VI','保罗六世']};
const decoded=value=>String(value||'').normalize('NFKC');
// This publisher uses one four-line section per player. Do not mix a score
// from one section with another player's line or infer missing shooting stats.
const DAILY_AUTHOR='94610075';
function dailyStats(line,score,sourceUrl){
 const match=/^数据:\s*(?:(\d{1,2})分钟\s+)?((?:\d{1,3}(?:分|板(?:\((?:\d{1,2}前板|前场\/后场情况不详)\))?|助|断|帽|失误|犯规))+)(?:\s+(\d{1,3}\/\d{1,3}))?(?:\s+三分(\d{1,3}\/\d{1,3}))?(?:\s+罚球(\d{1,3}\/\d{1,3}))?(?:\(官方数据暂缺,部分不详\))?$/.exec(line);
 if(!match)return null;
 const values=match[1]?{MIN:match[1]}:{};
 for(const [,value,unit] of match[2].matchAll(/(\d+)(分|前板|板|助|断|帽|失误|犯规)/g)){
  const label=({分:'PTS',板:'REB',前板:'OREB',助:'AST',断:'STL',帽:'BLK',失误:'TO',犯规:'PF'})[unit];
  if(values[label]!=null)return null;
  values[label]=value;
 }
 if(values.PTS==null&&!values.MIN||+values.OREB>+values.REB)return null;
 // Two independent reports disagree on turnovers in the Father Judge game.
 if(sourceUrl==='https://bbs.hupu.com/644850491.html')delete values.TO;
 const {statsMap}=require('./high-school-records');
 const counting=statsMap(values,score);
 // Partial reports sometimes have internally inconsistent shooting totals.
 // Only attach an explicit, reconcilable set. Never infer a missing split.
 if(values.PTS==null||!match[3]||!match[4]||!match[5])return counting;
 const [fg,three,ft]=match.slice(3).map(pair=>pair.replace('/','-'));
 const [made,attempts]=fg.split('-').map(Number), [threes,taken]=three.split('-').map(Number);
 if(threes>made||taken-threes>attempts-made)return counting;
 try{return statsMap({...counting,FG:fg,'3PT':three,FT:ft},score);}catch{return counting;}
}
// A daily roundup has no local timestamp. For these registered US teams
// only, an independently confirmed final can anchor the next Beijing day.
// It cannot create a fixture, set its tipoff or establish a final.
function dailyFinalDay(record){
 if(record.localTime||record.state!=='post'||record.scheduleStatus||record.opponentSchoolId||
    !Number.isInteger(record.schoolScore)||!Number.isInteger(record.opponentScore)||
    record.schoolScore===record.opponentScore)return null;
 const url=record.sourceUrl||'';
 const parts=/^https:\/\/www\.maxpreps\.com\/(ca|tn|inter-state)\/basketball\/game\/([a-z0-9-]+)\/(\d\d?)-(\d\d?)-(\d{4})\/\?c=[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.exec(url);
 const matchup=parts && record.date===[parts[5],parts[3].padStart(2,'0'),parts[4].padStart(2,'0')].join('-') && parts[2].split('-vs-');
 const known=record.schoolId==='notre-dame-prep-ny'&&url==='https://www.neprepbasketball.net/team/272487/games'||
  record.schoolId==='providence-tn-varsity'&&url===require('./high-school-records').BALLFROG_URL||
  matchup?.length===2&&(
   record.schoolId==='palos-verdes-varsity'&&parts[1]!=='tn'&&matchup.some(s=>/^palos-verdes-palos-verdes-estates(?:-ca)?$/.test(s))||
   record.schoolId==='providence-tn-varsity'&&parts[1]!=='ca'&&matchup.some(s=>/^providence-christian-academy-murfreesboro(?:-tn)?$/.test(s)));
 const date=Date.parse(record.date+'T00:00:00Z');
 return known&&Number.isFinite(date)?new Date(date+86400000).toISOString().slice(0,10):null;
}
function dailyResult(e,record,members,day){
 if(e.board!=='5073'||!/^【留洋日报】/.test(e.title)||day!==new Date(Date.parse(e.publishedAt)+8*3600000).toISOString().slice(0,10)||
    record.opponentSchoolId||members.length!==1)return null;
 const [member]=members, matches=[];
 const opponents=[record.opponent,...(OPPONENT_ALIASES[record.opponent]||[])];
 // The bracket has both Orange and Black. Never alias the entire program.
 if(record.schoolId==='veritas-national'&&record.id==='tarkanian-44055276'&&record.date==='2026-12-17'&&
    record.opponent==='Iowa United Black'&&e.sourceUrl==='https://bbs.hupu.com/644748032.html')opponents.push('Iowa United Prep');
 for(let i=0;i+3<e.paragraphs.length;i+=4){
  const [subject,other,result,line]=e.paragraphs.slice(i,i+4).map(decoded);
  const who=/^([^()]+)\(美高(?:EYBL)?\s+([^()]+(?:\([A-Z]{2}\))?)\)$/.exec(subject);
  const vs=/^对手:\s*([^()]+(?:\([A-Z]{2}\))?)\((中立|主|客)\)$/.exec(other);
  const final=/^赛果:\s*(\d{1,3})[-–](\d{1,3})\s+([胜负])$/.exec(result);
  if(!who||who[1]!==member.name||!exactName(who[2],hupuNames(record.schoolId))||
    !vs||!exactName(vs[1],opponents)||
    !final||/半场|首节|前三节|预计|预测|暂时|领先|落后/.test(line))continue;
  const a=Number(final[1]),b=Number(final[2]);
  if(!a||!b||a===b||Math.max(a,b)>250||(a>b)!==(final[3]==='胜'))continue;
  try{
   const stats=dailyStats(line,a,e.sourceUrl);
   if(stats)matches.push({score:[a,b],member,stats});
  }catch{return null;}
 }
 return matches.length===1?matches[0]:null;
}
const HUPU_AUTHORS=Object.freeze({'56098302':['24','5073'],[DAILY_AUTHOR]:['5073']});
const isHupuUrl=value=>/^https:\/\/bbs\.hupu\.com\/[1-9]\d{6,10}\.html$/.test(value);
function isMediaUrl(value){
 if(isHupuUrl(value))return true;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&
  (u.hostname==='news.zhibo8.com'&&/^\/(?:nba|cba|basketball)\/20\d\d-\d\d-\d\d\/[\w-]+\.htm$/.test(u.pathname)||
   u.hostname==='m.zhibo8.com'&&/^\/news\/web\/(?:nba|cba|basketball)\/20\d\d-\d\d-\d\d\/[\w-]+\.htm$/.test(u.pathname));
 }catch{return false;}
}
function schoolNames(schoolId){
 return [SCHOOLS[schoolId]?.name,SCHOOLS[schoolId]?.nameZh,...(EXTRA_SCHOOLS[schoolId]||[])].filter(Boolean);
}
const hupuNames=schoolId=>[...schoolNames(schoolId),...(HUPU_SCHOOLS[schoolId]||[])];
function aliases(record){
 return schoolNames(record.schoolId);
}
function contains(text,name){
 if(!name)return false;
 text=decoded(text);name=decoded(name);
 if(/^[\x00-\x7f]+$/.test(name)){
  const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
  return new RegExp('(?:^|[^a-z0-9])'+escaped+'(?:$|[^a-z0-9])','i').test(text);
 }
 return text.includes(name);
}
function validEvidence(e){
 if(!e||!isMediaUrl(e.sourceUrl)||!Array.isArray(e.paragraphs)||!e.paragraphs.length||e.paragraphs.length>12||
  e.paragraphs.some(p=>typeof p!=='string'||p.length>1000)||typeof e.title!=='string'||e.title.length>500||
  e.paragraphs.join('\n').length>4000)return false;
 const hash=createHash('sha256').update(e.paragraphs.join('\n')).digest('hex');
 const at=Date.parse(e.publishedAt||'');
 if(!Number.isFinite(at)||e.bodyHash!==hash)return false;
 if(isHupuUrl(e.sourceUrl))return Object.hasOwn(HUPU_AUTHORS,e.publisher)&&HUPU_AUTHORS[e.publisher].includes(e.board);
 return e.sourceUrl.includes(new Date(at+8*3600000).toISOString().slice(0,10));
}
const exactName=(value,names)=>names.some(name=>decoded(name).toLowerCase()===decoded(value).trim().toLowerCase());

function hupuScore(e,record){
 const day=new Date(Date.parse(e.publishedAt)+8*3600000).toISOString().slice(0,10);
 const opponent=[record.opponent,...hupuNames(record.opponentSchoolId),...(OPPONENT_ALIASES[record.opponent]||[])];
 const found=[];
 let scoreLines=0;
 for(const paragraph of e.paragraphs){
  const match=/^虎扑(\d{1,2})月(\d{1,2})日讯\s+(EYBL(?: Scholastic)?(?:联赛)?|美高(?:篮球|赛事|比赛)?|热身赛):\s*(.+?)\s*(\d{1,3})\s*[-–]\s*(\d{1,3})\s*(.+?)[。.]?$/.exec(decoded(paragraph));
  if(!match||Number(match[1])!==Number(day.slice(5,7))||Number(match[2])!==Number(day.slice(8)))continue;
  scoreLines++;
  const [, , , competition,first,a,b,tail]=match;
  if(tail.startsWith('战胜')&&Number(a)<=Number(b))continue;
  const second=tail.replace(/^战胜/,'');
  const friendly=competition==='热身赛';
  if(a===b||Number(a)>250||Number(b)>250)continue;
  if(exactName(first,hupuNames(record.schoolId))&&exactName(second,opponent))found.push({score:[Number(a),Number(b)],friendly});
  if(exactName(first,opponent)&&exactName(second,hupuNames(record.schoolId)))found.push({score:[Number(b),Number(a)],friendly});
 }
 return {score:null,scoreLines,...(found.length===1?found[0]:{})};
}

function hupuPlayerStats(e,member,score,allowUnnamedTeam,requireFullGame){
 if(!contains(e.title,member.name))return null;
 const matching=[];
 for(const paragraph of e.paragraphs){
  const text=decoded(paragraph).trim();
  const subject=/^(?:本场比赛,\s*)?(?:中国(?:球员|小将))?\s*/.exec(text)[0];
  const rest=text.slice(subject.length);
  if(!rest.startsWith(member.name))continue;
  const body=rest.slice(member.name.length);
  const team=/^\s*\(([^()]+)\)/.exec(body);
  if(team?!exactName(team[1],hupuNames(member.schoolId)):!allowUnnamedTeam)continue;
  const metrics=body.slice(team?.[0].length||0).trim().replace(/[。.]$/,'');
  if(requireFullGame&&!/^全场(?:比赛)?\s*(?:得到|贡献|拿下|砍下|\d)/.test(metrics))continue;
  // A made-three count alone supplies no attempts. Keep the explicit
  // overall field goals and counting line only, never infer a shooting split.
  const full=/^打满全场,(\d{1,2})分钟内(\d{1,2})投(\d{1,2})中,其中命中(\d{1,2})记三分,(得到[\d分篮板助攻盖帽抢断失误犯规]+)(?:,下半场带队逆转)?$/.exec(metrics);
  if(full&&(+full[1]!==32||+full[4]>+full[3]))continue;
  const values=full?statClauses('出场'+full[1]+'分钟,'+full[2]+'投'+full[3]+'中,'+full[5]):statClauses(metrics);
  if(full&&!(Number(values?.PTS)>=2*Number(full[3])+Number(full[4])))continue;
  if(values)matching.push(values);
 }
 if(matching.length!==1)return null;
 try{return require('./high-school-records').statsMap(matching[0],score);}catch{return null;}
}
function statClauses(metrics){
  const values={};
  const labels={'分':'PTS','篮板':'REB','助攻':'AST','抢断':'STL','盖帽':'BLK','失误':'TO','犯规':'PF'};
  for(const clause of metrics.split(',').map(value=>value.trim())){
   let match=/^(?:首发|替补)?(?:出场|出战|登场)\s*(\d{1,2}(?:\.\d)?)\s*分钟$/.exec(clause);
   if(match&&values.MIN==null){values.MIN=match[1];continue;}
   match=/^(?:(全场|投篮|三分|罚球)\s*)?(\d{1,3})\s*(?:(?:投|罚)\s*(\d{1,3})\s*中|中\s*(\d{1,3}))$/.exec(clause);
   if(match){const label=match[1]==='三分'?'3PT':match[1]==='罚球'?'FT':'FG';if(values[label]==null){values[label]=(match[3]||match[4])+'-'+match[2];continue;}}
   const summary=clause.replace(/^(?:全场(?:比赛)?\s*)?(?:得到|贡献|拿下|砍下)\s*/,'');
   const fields=[...summary.matchAll(/(\d{1,3})\s*(?:次|个)?\s*(分|篮板|助攻|抢断|盖帽|失误|犯规)/g)];
   if(fields.length&&fields.map(field=>field[0]).join('')===summary&&fields.every(field=>values[labels[field[2]]]==null)&&
     new Set(fields.map(field=>field[2])).size===fields.length){
    for(const [,value,label] of fields)values[labels[label]]=value;
    continue;
   }
   return null;
  }
  return values.PTS!=null||values.MIN!=null&&Object.keys(values).length>1?values:null;
}

// A tournament recap can lead with the losing team and identify the player
// in the same sentence. The next sentence must still have the same subject.
function compactRecap(e,record,member){
 if(!contains(e.title,member.name)||record.opponentSchoolId)return null;
 const matches=[];
 for(const paragraph of e.paragraphs){
  const text=decoded(paragraph);
  const pair=/^在北京时间今天(?:上午|下午|晚上)?结束的一场[^,。]{1,50}赛上,(?:来自[^,。]{1,25}的强校)?([^,。]+?)以(\d{1,3})比(\d{1,3})(不敌|战胜|击败)([^,。]+?)效力的([^,。]+)。小伙子本场(?:继续)?(?:首发|替补)出战,([^。]+?)(?:,帮助球队[^。]*)?。$/.exec(text);
  if(!pair||/半场|首节|前三节|进行中|预计|预测/.test(text))continue;
  const [,other,b,a,verb,name,team,line]=pair;
  if(name!==member.name||!exactName(team,aliases(record))||!exactName(other,[record.opponent,...(OPPONENT_ALIASES[record.opponent]||[])])||
    +a===+b||Math.max(+a,+b)>250||Math.min(+a,+b)<1||(+a>+b)!==(verb==='不敌'))continue;
  const values=statClauses(line.replace(/\((三分\d+中\d+)\)/,',$1'));
  if(!values?.PTS)continue;
  try{matches.push({member,score:[+a,+b],stats:require('./high-school-records').statsMap(values,+a)});}
  catch{return null;}
 }
 return matches.length===1?matches[0]:null;
}
function scoreIn(e,record){
 const school=aliases(record),opponent=[record.opponent,...(OPPONENT_ALIASES[record.opponent]||[])];
 const found=[];
 for(const raw of e.paragraphs){
  const text=decoded(raw);
  if(/回顾|上一场|上轮|此前|曾经|去年|去年同期|上赛季|明日|明天|将于|预告|预测|预计|有望|如果|假如|模拟|半场|首节|第一节|第二节|第三节|前三节|截至|暂时|进行中/.test(text))continue;
  if(record.schoolId==='bella-vista'&&/BV Academy|BV Open|BV Power|Bella Vista (?:National|Open|Power)|女子|女队/i.test(text))continue;
  for(const m of text.matchAll(/(\d{1,3})\s*[-:–]\s*(\d{1,3})\s*(战胜|击败|险胜|不敌|负于|输给)/g)){
   const before=text.slice(0,m.index).split(/[，,。;；!！]/).at(-1).trim().replace(/^(?:最终|本场|此役)\s*/,'').replace(/以\s*$/,'').trim();
   const after=text.slice(m.index+m[0].length).split(/[，,。;；!！]/)[0].trim();
   const exact=(text,names)=>names.some(n=>decoded(text).toLowerCase()===decoded(n).toLowerCase());
   const a=Number(m[1]),b=Number(m[2]);
   if(a===b||a>250||b>250||((/战胜|击败|险胜/.test(m[3]))!==(a>b)))continue;
   if(exact(before,school)&&exact(after,opponent))found.push([a,b]);
   if(exact(before,opponent)&&exact(after,school))found.push([b,a]);
  }
 }
 if(found.length!==1)return null;
 return found[0];
}
function playerStats(e,member,record,score){
 if(![member.name,member.englishName,...(member.aliases||[])].some(n=>contains(e.title,n)))return null;
 const paragraphs=e.paragraphs.filter(p=>contains(p,member.name)&&aliases(record).some(n=>contains(p,n)));
 if(paragraphs.length!==1)return null;
 const text=decoded(paragraphs[0]);
 if(/上一场|上轮|此前|场均|上赛季|明日|预计|队友|另外|此外|另有|其他球员|其余球员|全队|对手|分别/.test(text)||KNOWN_HIGH_SCHOOL_PLAYERS.some(p=>p.id!==member.id&&contains(text,p.name)))return null;
 const nameAt=text.indexOf(member.name),prefix=text.slice(0,nameAt);
 if(prefix.startsWith('效力于')){
  if(!aliases(record).some(team=>['的中国小将','的中国球员','的'].some(role=>prefix==='效力于'+team+role)))return null;
  const line=text.slice(nameAt+member.name.length).replace(/。$/,'').replace(/、/g,',').replace(/,出现了?(?=\d+次失误)/g,',');
  const values=statClauses(line);
  if(!values?.PTS)return null;
  try{return require('./high-school-records').statsMap(values,score);}catch{return null;}
 }
 const schoolName=aliases(record).map(decoded).find(n=>prefix.startsWith(n));
 const subject=/^(?:的|中国|旅美|小将|球员|后卫|前锋|中锋)*$/;
 if(!(schoolName&&subject.test(prefix.slice(schoolName.length)))){
  // A scoreboard clause can establish the school, but the following clause
  // must explicitly name this player without introducing another subject.
  const clause=prefix.split(/[，,。;；!！]/).at(-1).trim();
  if(!subject.test(clause)||!scoreIn({paragraphs:[prefix]},record))return null;
 }
 const suffix=text.slice(nameAt+member.name.length);
 // Statistical clauses must retain this player's subject. Unknown subjects,
 // including untracked teammates, cannot inherit the preceding player's name.
 for(const clause of suffix.split(/[，,。;；!！]/).map(s=>s.trim()).filter(Boolean)){
  const grammar=/^(?:(?:替补|首发|出场|登场|出战|上场|全场|投篮|得到|拿下|贡献|获得|砍下|最终|命中率|命中|三分|罚球|分钟|篮板|助攻|抢断|盖帽|失误|犯规|投|中|分|板|罚|次|个)|\d+(?:\.\d+)?|\s|[-+%/])+$/;
  if(!grammar.test(clause)&&!new Set(['攻防两端均有发挥','表现出色','发挥出色','效率出色','表现稳定','发挥稳定','贡献绝杀']).has(clause))return null;
 }
 const stats={};
 const patterns={MIN:/(\d{1,2}(?:\.\d)?)\s*分钟/,PTS:/(\d{1,3})\s*分(?!钟)/,REB:/(\d{1,3})\s*(?:个)?篮板/,AST:/(\d{1,3})\s*(?:次)?助攻/,STL:/(\d{1,3})\s*(?:次)?抢断/,BLK:/(\d{1,3})\s*(?:次)?盖帽/,TO:/(\d{1,3})\s*(?:次)?失误/,PF:/(\d{1,3})\s*(?:次)?犯规/};
 for(const [key,re]of Object.entries(patterns)){const matches=[...suffix.matchAll(new RegExp('(?<![\\d.])'+re.source,'g'))];if(matches.length>1)return null;if(matches[0])stats[key]=matches[0][1];}
 const fg=/(?:全场|投篮)\s*(\d{1,3})\s*投\s*(\d{1,3})\s*中/.exec(suffix);
 if(fg)stats.FG=`${fg[2]}-${fg[1]}`;
 for(const [label,re]of [['3PT',/三分\s*(\d{1,3})\s*投\s*(\d{1,3})\s*中/],['FT',/罚球\s*(\d{1,3})\s*罚\s*(\d{1,3})\s*中/]]){
  const m=re.exec(suffix);if(m)stats[label]=`${m[2]}-${m[1]}`;
 }
 if(stats.PTS==null)return null;
 try{return require('./high-school-records').statsMap(stats,score);}catch{return null;}
}
function matchRecord(e,record){
 if(record.season!==SEASON||!SCHOOLS[record.schoolId]||record.scheduleStatus)return null;
 const {gameTime}=require('./high-school-records');let time;try{time=gameTime(record);}catch{return null;}
 const published=Date.parse(e.publishedAt),start=Date.parse(time.startsAt.replace(' ','T')+'Z');
 const chinaDay=new Date(published+8*3600000).toISOString().slice(0,10);
 const localDates=[...e.paragraphs.join(' ').matchAll(/(?:美国)?当地时间\s*(?:(20\d\d)年)?(\d{1,2})月(\d{1,2})日/g)];
 const explicitLocal=localDates.length>0&&localDates.every(m=>(!m[1]||m[1]===record.date.slice(0,4))&&Number(m[2])===Number(record.date.slice(5,7))&&Number(m[3])===Number(record.date.slice(8,10)));
 if(localDates.length&&!explicitLocal)return null;
 const nextDay=new Date(Date.parse(time.dateKey+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 const nearbyDay=chinaDay===time.dateKey||chinaDay===nextDay&&published-start<=36*3600000;
 const hupu=isHupuUrl(e.sourceUrl);
 const members=KNOWN_HIGH_SCHOOL_PLAYERS.filter(p=>p.schoolId===record.schoolId||hupu&&p.schoolId===record.opponentSchoolId);
 const daily=hupu&&e.publisher===DAILY_AUTHOR;
 const finalDay=daily&&!time.timeKnown?dailyFinalDay(record):null;
 if(time.timeKnown ? published<start||published>start+73*3600000||!nearbyDay&&!explicitLocal :
    daily ? !finalDay || chinaDay!==finalDay : !explicitLocal)return null;
 const recap=!hupu&&members.length===1?compactRecap(e,record,members[0]):null;
 const reported=recap|| (daily?dailyResult(e,record,members,finalDay||time.dateKey):hupu?hupuScore(e,record):{score:scoreIn(e,record)});
 if(!reported?.score||daily&&time.timeKnown&&published-start<60*60000)return null;
 const {score}=reported;
 const candidates=daily||recap?[reported]:members.map(member=>({member,stats:hupu?
  hupuPlayerStats(e,member,score[member.schoolId===record.schoolId?0:1],members.length===1&&reported.scoreLines===1,reported.friendly):
  playerStats(e,member,record,score[0])})).filter(p=>p.stats);
 if(!candidates.length)return null;
 const players=candidates.map(({member,stats})=>({playerId:member.id,stats,statSources:Object.fromEntries(Object.keys(stats).map(k=>[k,e.sourceUrl]))}));
 return {...record,bootstrap:false,state:'post',schoolScore:score[0],opponentScore:score[1],players,
  sourceUrl:record.state==='post'?record.sourceUrl:e.sourceUrl,evidence:{...e,kind:'media-report'}};
}
function mergePlayerStats(record,candidate){
 const players=(record.players||[]).map(p=>({...p,stats:p.stats?{...p.stats}:undefined,statSources:p.stats?Object.fromEntries(Object.keys(p.stats).map(k=>[k,p.statSources?.[k]||record.sourceUrl])):undefined}));
 let added=false;
 for(const row of candidate.players){
  const prior=players.find(p=>p.playerId===row.playerId);
  if(prior?.dnp||Object.entries(row.stats).some(([k,v])=>prior?.stats?.[k]!=null&&String(prior.stats[k])!==v))return null;
  if(Object.keys(row.stats).some(k=>prior?.stats?.[k]==null))added=true;
  const sources=Object.fromEntries(Object.keys(row.stats).map(k=>{
   const existing=prior?.statSources?.[k];
   return [k,existing&&!isMediaUrl(existing)?existing:row.statSources[k]];
  }));
  if(prior){prior.stats={...prior.stats,...row.stats};prior.statSources={...prior.statSources,...sources};}
  else players.push({...row,statSources:sources});
 }
 // A snapshot carries one article per game. Do not switch citations for
 // identical data or orphan a field that only the previous report supports.
 if(record.state==='post'&&!added)return record;
 if(record.evidence){
  const url=candidate.evidence.sourceUrl;
  if(isMediaUrl(record.sourceUrl)&&record.sourceUrl!==url)return record;
  for(const player of players){
   const next=candidate.players.find(p=>p.playerId===player.playerId);
   if(Object.entries(player.statSources||{}).some(([k,source])=>isMediaUrl(source)&&!next?.statSources[k]))return record;
  }
 }
 return {...candidate,players};
}
function interimTitle(value){
 const title=decoded(value).replace(/[\s\u200b\ufeff]/g,'');
 // A score-like sentence in the body is insufficient when the publisher
 // explicitly labels this as an in-progress report.
 if(/进行中|比赛(?:正在|仍在|还在)进行|实时战报|直播中(?!国)|(?:中场|半场|首节|第?[一二三123]节|前[两二三23]节)(?:比赛)?(?:战报|快报|简报|速报)/.test(title))return true;
 // Finals often mention the opening quarter or compare the two halves.
 // Strip the period first so “半场比赛结束” cannot count as “比赛结束”.
 const rest=title.replace(/(?:中场休息|半场|首节|第?[一二三123]节|前[两二三23]节)(?:比赛)?/g,' ');
 if(rest===title)return false;
 return !/(?:终场|比赛结束)(?!前)|完场|赛后|最终|全场(?:比赛|战报|数据|得到|拿下|砍下|贡献|出战|出场|\d)|(?:逆转|助队|随队)取胜/.test(rest);
}
function inspectMediaResult(e,records,now=null){
 if(!validEvidence(e)||/预告|回顾|上一场|上赛季|明日|明天|场均/.test(e.title)||interimTitle(e.title)||now&&Date.parse(e.publishedAt)>now.getTime()+300000)return {result:null,reason:'invalid_evidence'};
 const unique=new Map(records.map(r=>[`${r.schoolId}:${r.id}`,r]));
 const matches=[...unique.values()].map(record=>({record,candidate:matchRecord(e,record)})).filter(m=>m.candidate);
 if(matches.length!==1)return {result:null,reason:matches.length?'ambiguous_fixture':'unmatched_report'};
 const {record,candidate}=matches[0];
 if(e.publisher===DAILY_AUTHOR&&!record.localTime&&[...unique.values()].some(other=>
    other!==record&&other.schoolId===record.schoolId&&!other.scheduleStatus&&
    Math.abs(Date.parse(other.date)-Date.parse(record.date))<=86400000&&
    exactName(other.opponent,[record.opponent,...(OPPONENT_ALIASES[record.opponent]||[])])))
   return {result:null,reason:'ambiguous_fixture'};
 if(record.state==='post'&&(record.schoolScore!==candidate.schoolScore||record.opponentScore!==candidate.opponentScore))
  return {result:null,reason:'final_score_conflict',candidate,storedScore:[record.schoolScore,record.opponentScore],reportedScore:[candidate.schoolScore,candidate.opponentScore]};
 // Resolve fixture identity before applying stored-statistic protection. A
 // conflicting prior stat must never disambiguate two possible fixtures.
 const result=mergePlayerStats(record,candidate);
 return {result,reason:result?null:'player_stat_conflict'};
}
function mediaResult(e,records,now=null){return inspectMediaResult(e,records,now).result;}
function validateMediaRecord(record){
 const evidence=record.evidence;
 if(!evidence)return;
 if(evidence.kind!=='media-report')throw Error('invalid media evidence kind');
 const anchored=evidence.publisher===DAILY_AUTHOR&&isHupuUrl(evidence.sourceUrl)&&dailyFinalDay(record);
 const base={...record,state:anchored?'post':'pre',players:undefined,
  sourceUrl:anchored?record.sourceUrl:SCHOOLS[record.schoolId]?.url,evidence:undefined};
 const expected=mediaResult(evidence,[base]);
 if(!expected||expected.schoolScore!==record.schoolScore||expected.opponentScore!==record.opponentScore)throw Error('media evidence matchup/final mismatch');
 const primaryHupu=isHupuUrl(record.sourceUrl);
 if(primaryHupu&&record.sourceUrl!==evidence.sourceUrl)throw Error('Hupu evidence must match the article used for the result');
 for(const row of record.players||[]){
  const parsed=expected.players.find(p=>p.playerId===row.playerId);
  if(primaryHupu&&(!parsed||row.dnp||Object.keys(row.stats||{}).some(label=>row.statSources?.[label]!==evidence.sourceUrl)))
   throw Error('Hupu player statistics require matching article provenance');
  for(const [label,url]of Object.entries(row.statSources||{}))if(isMediaUrl(url)&&
   (url!==evidence.sourceUrl||!parsed||String(row.stats?.[label])!==String(parsed.stats?.[label])))throw Error('media evidence statistics mismatch');
 }
 if(isMediaUrl(record.sourceUrl)&&!(record.players||[]).some(p=>p.statSources&&Object.values(p.statSources).includes(record.sourceUrl)))throw Error('media evidence provenance missing');
}
module.exports={mediaResult,inspectMediaResult,isHupuUrl,isMediaUrl,validateMediaRecord,HUPU_AUTHORS,DAILY_AUTHOR,dailyFinalDay};
