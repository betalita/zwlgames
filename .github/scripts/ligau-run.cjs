'use strict';
const fs=require('node:fs');
const {collect,nextDue}=require('./ligau-site.cjs');
const file='data/ligau-2026-27.json';

// Share the existing cheap probe. A failing website does not cause a browser
// launch on every probe. Only scheduled catch-up slots can retry a stale run.
function shouldRun(prior,now,cron,verify=false) {
  const due=nextDue(prior,now);
  if (verify && Number.isFinite(due)) return true;
  if (due>now) return false;
  if (now-due<=30*60000) return true;
  if (cron==='20 21,11 * * *') return true;
  return cron==='7,27,47 * * * *' && new Date(now).getUTCMinutes()<20 &&
    new Date(now).getUTCHours()%2===0;
}
async function main() {
  const prior=JSON.parse(fs.readFileSync(file,'utf8'));
  const now=Date.now();
  const verify=process.env.LIGA_VERIFY==='true';
  if (process.argv[2]==='--probe') {
    const due=shouldRun(prior,now,process.env.LIGA_CRON,verify);
    fs.appendFileSync(process.env.GITHUB_OUTPUT,'due='+due+'\n');
    return;
  }
  const next=await collect({prior,now,verify});
  if (next===prior) return;
  const data=JSON.stringify(next)+'\n';
  if (Buffer.byteLength(data)>12*1024*1024) throw Error('capture exceeded limit');
  fs.writeFileSync(file,data);
  console.log('Liga U updated',next.schedule.length,'fixtures',Object.keys(next.details).length,'detail entries');
}
if (require.main===module) main().catch(()=>{console.error('Liga U collection failed, previous capture retained');process.exitCode=1;});
module.exports={shouldRun};
