const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PublicAdmission}=require('../dist/stories/public-admission');
const status=n=>e=>e.getStatus()===n;
test('bounded burst refills at configured rate, never beyond capacity',async()=>{
 let now=0; const gate=new PublicAdmission(60,2,2,()=>now);
 await gate.run(()=>1);await gate.run(()=>2);
 await assert.rejects(gate.run(()=>assert.fail()),status(429));
 now=999;await assert.rejects(gate.run(()=>assert.fail()),status(429));
 now=1000;assert.equal(await gate.run(()=>3),3);
 now=100000;await gate.run(()=>1);await gate.run(()=>2);
 await assert.rejects(gate.run(()=>assert.fail()),status(429));
});
test('concurrency rejects without spending token and releases on rejection',async()=>{
 let release; const wait=new Promise(r=>release=r);const gate=new PublicAdmission(60,3,1,()=>0);
 const running=gate.run(()=>wait);await assert.rejects(gate.run(()=>assert.fail()),status(429));
 release();await running;await assert.rejects(gate.run(()=>{throw Error('failure')}),/failure/);
 assert.equal(await gate.run(()=>42),42);await assert.rejects(gate.run(()=>assert.fail()),status(429));
});
test('feed and playback quotas are independent',async()=>{
 const feed=new PublicAdmission(60,1,1,()=>0),play=new PublicAdmission(60,1,1,()=>0);
 await feed.run(()=>1);await assert.rejects(feed.run(()=>assert.fail()),status(429));assert.equal(await play.run(()=>2),2);
});
