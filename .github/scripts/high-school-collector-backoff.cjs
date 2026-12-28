'use strict';
const { MAXPREPS, WASATCH_MAXPREPS, LEGIT_TEAMS } = require('./high-school-lib/high-school-external');
const { LISTING, ZHIBO_ARCHIVE, HUPU_LISTINGS, DAILY_PAGES } = require('./high-school-media.cjs');

// Closed list of exact resources. In particular, keep the main Hupu
// player board, tournament/league feeds and all individual game pages live.
const feeds = new Map([[LISTING,'zhibo8'],[ZHIBO_ARCHIVE,'zhibo8-archive'],[HUPU_LISTINGS[0],'hupu-cba'],
  ...DAILY_PAGES.map((url,i)=>[url,i===0?'hupu-archive':'hupu-archive-'+(i+2)])]);
const palos = require('./high-school-lib/high-school-palos-verdes');
const supplements = require('./high-school-lib/high-school-supplements');
const resources = new Map([
  [supplements.schoolUrl,'bella-vista-eybl'], [supplements.opponentUrl,'opponent-paul-vi'],
  ...supplements.grind.map(row => [row.url,row.id]),
  [palos.schedule,'maxpreps-palos-verdes'],[palos.pac,'gamebook-pac-shores'],[palos.flight,'gamebook-take-flight'],
  ...feeds,
  [require('./high-school-lib/high-school-nashville-fixtures').url,'nashville'],
  [WASATCH_MAXPREPS.url,'maxpreps-wasatch'],
  [MAXPREPS['veritas-national'].url,'maxpreps-veritas'],
  [MAXPREPS['providence-tn-varsity'].url,'maxpreps-providence'],
  ...['wasatch-national','veritas-national','bella-vista'].map(id =>
    ['https://legitgm.com/stats/team?team='+LEGIT_TEAMS[id].id,'legitgm-'+id]),
]);
const minute = 60000, maxDelay = 360*minute;
const delay = failures => [15,30,60][failures-1]*minute;
function retryDelay(header, now) {
  if (typeof header !== 'string') return 0;
  if (/^\d+$/.test(header)) return Math.min(Number(header)*1000,maxDelay);
  if (!header.endsWith(' GMT')) return 0;
  return Math.min(Date.parse(header)-now || 0,maxDelay);
}

function createReader({ previous, now, fetchText, onAccess }) {
  const at=now.getTime(), sourceBackoff={}, cache=new Map(), skipped=new Map();
  // Snapshot data is untrusted. Copy only bounded counters and timestamps.
  for (const key of resources.values()) {
    const {status, failures, failedAt, retryAt}=previous?.sourceBackoff?.[key] || {};
    if (![403,429].includes(status) || ![1,2,3].includes(failures) ||
        !Number.isSafeInteger(failedAt) || failedAt>at || at-failedAt>=24*60*minute ||
        !Number.isSafeInteger(retryAt) || retryAt<failedAt+delay(failures) || retryAt>failedAt+maxDelay) continue;
    sourceBackoff[key]={status,failures,failedAt,retryAt};
  }
  const read=(url,{optional=false}={})=>{
    const key=resources.get(url);
    const eligible=key && (feeds.has(url) || optional===true);
    const prior=key && sourceBackoff[key];
    if (!cache.has(url)) {
      if (eligible && prior?.retryAt>at) {
        const message='source cooldown: '+key;
        skipped.set(message,{status:'skipped',reason:'source_cooldown',resource:key,retryAt:prior.retryAt});
        cache.set(url,Promise.reject(Error(message)));
      } else {
        onAccess();
        cache.set(url,Promise.resolve().then(()=>fetchText(url)).then(body=>{
          if (key) delete sourceBackoff[key];
          return body;
        },error=>{
          const status=error?.status ?? Number(/^(?:official source )?HTTP (403|429)$/.exec(error?.message)?.[1]);
          if (![403,429].includes(status)) throw error;
          if (eligible) {
            const failures=Math.min((prior?.failures||0)+1,3);
            const retryAt=at+Math.max(delay(failures),retryDelay(error.retryAfter,at));
            sourceBackoff[key]={status,failures,failedAt:at,retryAt};
          }
          throw Error('official source HTTP '+status);
        }));
      }
    }
    return cache.get(url);
  };
  return { read,cache,skipped,sourceBackoff };
}
module.exports={createReader};
