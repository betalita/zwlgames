'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { collect } = require('./high-school-collector.cjs');
const { parseIolani, url } = require('./high-school-lib/high-school-iolani');
const { WASATCH_MAXPREPS } = require('./high-school-lib/high-school-external');
const { SCHOOLS } = require('./high-school-lib/high-school-roster');

const now = new Date('2026-12-22T10:25:22Z');
const before = '2026-12-22T09:15:00.000Z';
const pending = fs.readFileSync(__dirname + '/fixtures/iolani-2026.html', 'utf8')
  .replace(' W13 ', ' Wasatch, UT ').replace(' W14 ', ' Father Judge, PA ')
  .replace(' W15 ', ' CIA Bella Vista, AZ ').replace(' W16 ', ' St. Paul VI, VA ');
const results = pending.replace(' Wasatch, UT </h3> <h3></h3> Visitor: <h3> Father Judge, PA </h3> <h3></h3>',
  ' Wasatch, UT </h3> <h3>47</h3> Visitor: <h3> Father Judge, PA </h3> <h3>38</h3>');
const games = parseIolani(pending, now);
const wasatch = games.find(g => g.id === 'iolani-2026-game-24');
const bella = games.find(g => g.id === 'iolani-2026-game-23');

async function run({ html = results, game = wasatch, fetchedAt = before, receipt = true } = {}) {
  const previous = {
    schools: [bella, game].map(g => ({ schoolId:g.schoolId, games:[g], mode:'automatic', fetchedAt })),
    schoolChecks: receipt ? { [wasatch.schoolId]:{ attemptedAt:before, status:'ok' } } : {},
  };
  const copy = structuredClone(previous), reads = [];
  const snapshot = await collect({ previous, now, schoolIds:[bella.schoolId], postgameOnly:true,
    fetchText:async target => {
      reads.push(target);
      if (target === url) return html;
      throw Error('unavailable');
    } });
  assert.deepEqual(previous, copy);
  assert.equal(reads.filter(target => target === url).length, 1);
  assert.ok(!reads.includes(SCHOOLS[wasatch.schoolId].url) && !reads.includes(WASATCH_MAXPREPS.url));
  assert.deepEqual(snapshot.schoolChecks[wasatch.schoolId], previous.schoolChecks[wasatch.schoolId]);
  assert.ok(!snapshot.postgameChecks[wasatch.schoolId + ':' + wasatch.id]);
  return snapshot.schools.find(entry => entry.schoolId === wasatch.schoolId);
}

test('one Bella Vista bracket read delivers a known Wasatch final without consuming its next statistics check',async () => {
  const updated = await run();
  assert.equal(updated.fetchedAt,now.toISOString());
  assert.deepEqual(updated.games,[{ ...wasatch,state:'post',schoolScore:47,opponentScore:38 }]);
});

test('shared evidence cannot replace a final, reschedule, invent a match, refresh a receipt or publish a tie',async () => {
  for (const options of [
    { game:{...wasatch,state:'post',schoolScore:49,opponentScore:38} },
    { game:{...wasatch,localTime:'20:30'} }, { game:{...wasatch,opponent:'Kahuku High School'} },
    { game:{...wasatch,id:'iolani-2026-game-25'} }, { html:pending },
    { html:results.replace('<h3>47</h3> Visitor: <h3> Father Judge','<h3>38</h3> Visitor: <h3> Father Judge') },
    { html:'incomplete' }, { fetchedAt:now.toISOString() }, { receipt:false }
  ]) {
    const entry = await run(options);
    assert.deepEqual(entry.games,[options.game || wasatch]);
    assert.equal(entry.fetchedAt,options.fetchedAt || before);
  }
});

test('a slow school calendar cannot delay the independent organizer request and a failed bracket is not fetched twice',async () => {
  let unblock;
  const calendar = new Promise(resolve => { unblock = resolve; });
  const reads = [];
  const previous = { schools:[{schoolId:bella.schoolId,mode:'automatic',fetchedAt:before,games:[bella]}] };
  const job = collect({ previous, now, postgameOnly:true, schoolIds:[bella.schoolId],
    fetchText:async target => {
      reads.push(target);
      if (target !== url) await calendar;
      throw Error('not available');
    } });
  await new Promise(resolve => setImmediate(resolve));
  const concurrent = reads.slice();
  unblock();
  const result = await job;
  assert.ok(concurrent.includes(url) && concurrent.some(target => target !== url));
  assert.equal(reads.filter(target => target === url).length,1);
  assert.equal(result.sources.find(source=>source.source==='iolani').status,'error');
  assert.ok(result.schools[0].games.some(g=>g.id===bella.id && g.state==='pre'));
});
