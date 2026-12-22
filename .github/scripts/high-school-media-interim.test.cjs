'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { createHash } = require('node:crypto');
const { inspectMediaResult } = require('./high-school-lib/high-school-media-evidence');
const { normalizeRecord } = require('./high-school-lib/high-school-records');

const game = { id:'bella-elite', season:2027, schoolId:'bella-vista', date:'2026-11-12',
  localTime:'19:00', timeZone:'America/Phoenix', opponent:'Elite Sports Academy', venue:'unknown',
  sourceUrl:'https://www.bellavistaathletics.com/', state:'pre' };
const paragraphs = ['美高热身赛，贝拉维斯塔预备高中以78-58战胜Elite Sports Academy。',
  '贝拉维斯塔预备高中的张宇辰替补登场15分钟，拿下6分3篮板。'];
function article(title, publishedAt='2026-11-13T02:33:00Z') {
  return { sourceUrl:'https://news.zhibo8.com/nba/2026-11-13/6af68b22f283f.htm',
    publishedAt, title, paragraphs, bodyHash:createHash('sha256').update(paragraphs.join('\n')).digest('hex') };
}

test('interim titles cannot establish a final or fill an existing final with partial stats', () => {
  const confirmed = { ...game, state:'post', schoolScore:78, opponentScore:58 };
  for (const title of [
    '半场战报：张宇辰拿下6分3篮板', '首节战报！张宇辰6分3篮板', '美高：张宇辰首节砍下6分',
    '美高比赛正在进行中，张宇辰拿下6分3篮板', '【比赛进行中】张宇辰6分3篮板',
    '半 场 比 赛 结 束：张宇辰拿下6分3篮板', '第３节结束 张宇辰拿下6分',
    '前三节张宇辰拿下6分3篮板', '半场战报：张宇辰拿下6分，全场欢呼',
  ]) {
    for (const fixture of [game, confirmed])
      assert.equal(inspectMediaResult(article(title), [fixture]).result, null, title);
  }
});

test('a final report can discuss an earlier quarter without losing its score or player stats', () => {
  for (const title of ['上半场手感不佳，张宇辰全场拿下6分3篮板', '张宇辰首节得分，最终随队取胜',
    '终场战报：张宇辰上半场替补出战', '张宇辰上半场替补出战，比赛结束拿下6分', '张宇辰拿下6分3篮板']) {
    const { result } = inspectMediaResult(article(title,'2026-11-13T04:12:00Z'), [game]);
    assert.equal(result?.schoolScore, 78, title);
    assert.equal(normalizeRecord(result).players[0].stats.PTS, '6');
  }
});
