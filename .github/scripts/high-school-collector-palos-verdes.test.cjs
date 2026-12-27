'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const palos = require('./high-school-lib/high-school-palos-verdes');
const { details } = require('./high-school-lib/high-school-gamebook-detail');
const { parseGamebook } = require('./high-school-lib/high-school-gamebook');
const { collect, dueSchools } = require('./high-school-collector.cjs');
const { normalizeRecord } = require('./high-school-lib/high-school-records');
const { validateSnapshot } = require('./high-school-lib/high-school-snapshot');
const now = new Date('2026-12-27T10:00:00Z');
const entry = snapshot => snapshot.schools.find(e => e.schoolId === palos.schoolId);
const sources = [palos.schedule, palos.pac, palos.flight];

function gamebook(url, change = () => {}) {
  function line([min,tp,treb,ast,stl,blk,to,pf,oreb,dreb,fg,three,ft]) {
    const [fgm,fga] = fg.split('-'), [fgm3,fga3] = three.split('-'), [ftm,fta] = ft.split('-');
    return {min,tp,treb,ast,stl,blk,to,pf,oreb,dreb,fgm,fga,fgm3,fga3,ftm,fta};
  }
  function athlete(name,jersey,starter,stats) {
    return url === palos.pac ? { name, uni:jersey, gs:String(+starter), gp:'1', ...stats } :
      { name, num:jersey, starter:+starter, gp:1, s:stats };
  }
  function side(name,score,{periods,totals,rows,team}) {
    const players = rows.map(([jersey,player,starter,...values]) => athlete(player,jersey,starter,line(values)));
    const [oreb,dreb,to] = team;
    players.push(athlete('TEAM','TM',false,{oreb,dreb,to}));
    return { name, score, stats:line(totals), periods:[...periods], players };
  }
  const games = palos.fixtures.filter(row => row.sourceUrl === url).map(row => {
    const box = palos.boxes[row.date], detail = details[row.date];
    return { ...box.match, teams:[
      side('Palos Verdes', row.schoolScore, detail.school),
      side(box.opponent, row.opponentScore, detail.opponent),
    ] };
  });
  change(games);
  return '<link rel="canonical" href="'+url+'"/><p>Redondo Union High School</p><script>'+(url===palos.pac ?
    'const games='+JSON.stringify(games)+';const $=1;' : 'const G='+JSON.stringify(games)+',P={};')+'</script>';
}

test('two tournament formats verify four exact varsity games and emit only the tracked player', () => {
  const rows = [palos.pac,palos.flight].flatMap(url => parseGamebook(url, gamebook(url)));
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => normalizeRecord(row).players[0].stats.PTS), ['15','15','16','9']);
  assert.ok(rows.every(row => row.players.length === 1 && row.players[0].playerId === 'cuishiyi'));
  assert.throws(() => parseGamebook(palos.pac, gamebook(palos.flight)), /identity/);
  for (const alter of [
    games => games.push(games[0]),
    games => games[0].court++,
    games => games[0].teams[0].players.find(p => p.name === 'Max Cui').starter = 0,
    games => games[0].teams[0].players.find(p => p.name === 'Max Cui').num = '30',
    games => games[0].teams[0].players.find(p => p.name === 'Max Cui').name = 'Other Cui',
    games => games[0].teams[1].players.pop(),
    games => games[0].teams[1].players.at(-1).s.oreb++,
    games => games[0].teams[1].players[0].s.ast++,
    games => games[0].teams[1].stats.to++,
    games => delete games[0].teams[1].stats.blk,
    games => { games[0].teams[0].periods[0]++; games[0].teams[0].periods[1]--; },
    games => games[0].teams[0].periods.pop(),
    games => games[0].teams[1].score++,
    games => games[0].teams[1].name = 'Another school',
    games => games[0].teams[0].players[0].num = '23',
    games => games[0].teams[0].players[0].name = 'Other Cui',
    games => games[0].teams[0].players[0].gp = 0,
    games => games[0].teams[0].players[0].s.ast++,
    games => games[0].teams[0].players[0].s.fgm++,
  ]) assert.throws(() => parseGamebook(palos.flight, gamebook(palos.flight, alter)));
});

test('the default path reads no new school, schedule or box sites, including scoped postgame checks', async () => {
  const seen = [];
  const fetchText = async url => { seen.push(url); throw Error('offline'); };
  const initial = await collect({ now, fetchText });
  const first = entry(initial);
  assert.equal(first.mode, 'verified-seed');
  assert.equal(first.fetchedAt, palos.verifiedAt);
  assert.equal(first.games.length, 26);
  assert.doesNotMatch(JSON.stringify(first), /Luke Dalis|Matthew Diggs|boxscore|teamStats|athletes/);
  assert.ok(first.games.every(g => !g.players || g.players.every(p => p.playerId === 'cuishiyi')));
  assert.equal(first.games.filter(r => r.state === 'post').length, 14);
  assert.equal(first.games.filter(r => r.players?.length).length, 5);
  assert.equal(dueSchools(initial, now).get(palos.schoolId).size, 1);
  const retry = await collect({ now, previous:initial, postgameOnly:true, schoolIds:[palos.schoolId], fetchText });
  assert.deepEqual(entry(retry), first);
  assert.equal(retry.schoolChecks[palos.schoolId].status, 'source_error');
  assert.ok(!seen.some(url => sources.includes(url) || /pvpusd|palos-verdes|gamebookstats|nfhsnetwork/i.test(url)));
  const count = seen.length;
  assert.equal(await collect({ now, previous:retry, postgameOnly:true, schoolIds:[palos.schoolId], fetchText }), retry);
  assert.equal(seen.length, count);
  const tampered = structuredClone(initial);
  entry(tampered).games.find(r => r.players).players[0].stats.AST++;
  assert.throws(() => validateSnapshot(tampered, now), /unverified static seed/);
});

test('explicit organizer access reads two pages only once and never enables the separate varsity feed', async () => {
  const reads = [];
  const fetchText = async url => {
    if (sources.includes(url)) { reads.push(url); return gamebook(url); }
    throw Error('offline');
  };
  const previous = await collect({ now, fetchText, palosGamebookApproved:true });
  const refreshed = await collect({ now, previous, fetchText, palosGamebookApproved:true });
  assert.deepEqual(reads, [palos.pac, palos.flight]);
  assert.equal(previous.sources.filter(r => r.source==='gamebook' && r.status==='ok').length, 2);
  assert.deepEqual(entry(previous), entry(refreshed));
});

test('the optional varsity source upgrades a verified date in place and a failed refresh retains it', async () => {
  const data = { schoolName:'Palos Verdes',year:'26-27',gender:'Boys',sport:'Basketball',level:'Varsity' };
  const page = '<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{teamContext:{data}}}})+'</script>'+
    '<table><thead><tr><th>Date/Time</th><th>Opponent</th><th>Result</th></tr></thead>'+
    '<tr><td><a href="/ca/basketball/game/example/12-26-2026/?c=7103774a-0aed-43c0-bb4a-c5e0464f22ff">12/26</a>'+
    '</td><td><span class="name">Warren</span></td><td>W 70-61</td></tr></table>';
  const reads = [];
  const fetchText = async url => {
    if (sources.includes(url)) reads.push(url);
    if (url === palos.schedule) return page;
    throw Error('offline');
  };
  const previous = await collect({now, fetchText, palosMaxPrepsApproved:true});
  assert.deepEqual(reads, [palos.schedule]);
  const first = entry(previous);
  assert.equal(first.mode, 'automatic');
  assert.equal(first.games.length, 26);
  const upgraded = first.games.find(game => game.id === 'pv-varsity-2026-12-26');
  assert.equal(upgraded.schoolScore, 70);
  assert.equal(normalizeRecord(upgraded).players[0].state, 'missing');
  const next = await collect({ now:new Date(+now+3600000), previous, fetchText:async () => { throw Error('offline'); } });
  assert.deepEqual(entry(next), first);
});

test('a due varsity fixture can receive an exact shared-media result with both new source gates closed', async () => {
  const previous = await collect({now, fetchText:async () => { throw Error('offline'); }});
  const tid = 123456789, title = '美高赛后 崔世一得到11分';
  const thread = { tid, title, authorId:'56098302', fid:'24', url:'/'+tid+'.html', status:0,
    visibleRange:'ALL_SEE', createdAt:+now-60000, content:'<p>当地时间12月26日</p>'+
      '<p>虎扑12月27日讯 美高比赛：帕洛斯维德高中67-63战胜Warren。</p><p>崔世一得到11分5篮板。</p>' };
  const listing = '<li class="bbs-sl-web-post-body"><a href="'+thread.url+'" class="p-title">'+title+
    '</a><div class="post-auth"><a href="https://my.hupu.com/27066519444214"></a></div></li>';
  const url = 'https://bbs.hupu.com'+thread.url;
  const seen = [];
  const fetchText = async u => {
    seen.push(u);
    if (u === url) return '<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{detail:{thread}}}})+'</script>';
    return listing;
  };
  const result = await collect({now,previous,fetchText,postgameOnly:true,schoolIds:[palos.schoolId]});
  assert.equal(seen.filter(u => u === url).length, 1);
  assert.equal(seen.some(u => sources.includes(u)), false);
  const published = entry(result);
  assert.equal(published.mode, 'automatic');
  const row = published.games.find(g => g.opponent === 'Warren');
  assert.equal(row.sourceUrl, url);
  assert.equal(row.bootstrap, false);
  assert.deepEqual(normalizeRecord(row).players[0].stats, {PTS:'11',REB:'5'});
});

test('the collector accepts at most the current registered school count, including historical schools', () => {
  const { SCHOOLS, LEAGUE, SEASON } = require('./high-school-lib/high-school-roster');
  const ids = Object.keys(SCHOOLS);
  const input = { schemaVersion:1,league:LEAGUE,season:SEASON,generatedAt:now.toISOString(),
    schools:ids.map(schoolId => ({schoolId,mode:'automatic',fetchedAt:now.toISOString(),games:[]})),
    schoolChecks:Object.fromEntries(ids.map(id => [id,{status:'ok',attemptedAt:now.toISOString()}])) };
  assert.equal(validateSnapshot(input,now).schools.length,ids.length);
  assert.throws(() => validateSnapshot({...input,schools:[...input.schools,input.schools[0]]},now),/snapshot identity/);
  assert.throws(() => validateSnapshot({...input,schoolChecks:{...input.schoolChecks,unknown:{}}},now),/invalid school checks/);
});

test('a verified game retains team totals and starters without exporting an opponent directory', () => {
  const url = palos.flight;
  const input = gamebook(url, games => {
    games[0].teams.reverse();
    games[0].teams[1].players.reverse();
    games[0].teams[0].players.push({name:'Roster only',gp:0,num:'55',starter:0});
  });
  const [record] = parseGamebook(url, input);
  assert.doesNotMatch(JSON.stringify(record), /Dalis|Diggs|Roster only|boxscore|teamStats|athletes/);
  const game = normalizeRecord(record);
  assert.equal(game.period,4);
  assert.deepEqual(game.home.linescores.map(s => s.value), [19,15,12,17]);
  assert.deepEqual(game.away.linescores.map(s => s.value), [10,8,13,19]);
  assert.ok(game.boxscore.every(side => side.groups[0].athletes.filter(a => a.starter).length === 5));
  assert.ok(game.boxscore[0].groups[0].athletes.find(a => a.id === 'cuishiyi').starter);
  assert.doesNotMatch(JSON.stringify(game), /Roster only/);
  assert.throws(() => parseGamebook(url, input.replace('Redondo Union High School','Other venue')), /venue/);
  assert.throws(() => parseGamebook(palos.pac,gamebook(palos.pac,games => { games[1].round='Final'; })), /fixture/);
});
