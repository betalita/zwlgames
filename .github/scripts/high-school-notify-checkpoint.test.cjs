'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {notifySnapshot}=require('./high-school-notify.cjs');
const {checkpoint}=require('./high-school-lib/high-school-checkpoint');
const {TRACKED_SCHOOLS, LEAGUE, SEASON}=require('./high-school-lib/high-school-roster');

test('post only compact fingerprints and checks for a complete automatic roster',async()=>{
 const generatedAt='2026-12-28T01:00:00.000Z',ids=Object.keys(TRACKED_SCHOOLS);
 const snapshot={schemaVersion:1,season:SEASON,league:LEAGUE,generatedAt,
  schools:ids.map(schoolId=>({schoolId,mode:'automatic',fetchedAt:generatedAt,games:[{id:'private-facts',schoolId}]})),
  schoolChecks:Object.fromEntries(ids.map(id=>[id,{attemptedAt:generatedAt,status:'ok'}]))};
 let posted;
 const result=await notifySnapshot({url:'https://example.com/internal/high-school/snapshot-ready',token:'private-token',
  generatedAt,snapshot,revision:'a'.repeat(40),fetchImpl:async(_,req)=>{
   posted=req.body;return {status:200,json:async()=>({ok:true,checkpoint:true})};
  }});
 assert.equal(result.checkpoint,true);
 assert.ok(posted.length<2400);
 assert.doesNotMatch(posted,/private-facts|private-token|games/);
 const hint=JSON.parse(posted).checkpoint;
 assert.deepEqual(hint,checkpoint(snapshot));
 snapshot.schools[0].games[0].evidence={bodyHash:'corrected'};
 assert.notDeepEqual(checkpoint(snapshot),hint);
 snapshot.schoolChecks[ids[0]].status='source_error';
 assert.equal(checkpoint(snapshot),undefined);
 snapshot.schoolChecks[ids[0]].status='ok';
 snapshot.schools.pop();
 assert.equal(checkpoint(snapshot),undefined);
});
