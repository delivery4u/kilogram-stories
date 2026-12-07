// Run against dedicated Stories database only; never the main marketplace DB.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const {setTimeout:sleep}=require('node:timers/promises');
const {gzipSync}=require('node:zlib');
const token=randomBytes(32).toString('hex');
const port=process.env.STORIES_SMOKE_PORT||'3219';
const base='http://127.0.0.1:'+port;
const path='/internal/v1/stories';
const auth={Authorization:'Bearer '+token,'x-stories-actor':'runtime-smoke','Content-Type':'application/json'};
const draft={channelId:'kilogram-official',locale:'pl',title:'runtime-smoke-'+randomBytes(8).toString('hex')};
let child;
async function request(route,status,opts={}){
 const r=await fetch(base+route,{...opts,signal:AbortSignal.timeout(10000)});
 const body=await r.text();
 assert.equal(r.status,status,route+' expected '+status+' got '+r.status);
 return body?JSON.parse(body):null;
}
async function start(enabled){
 child=spawn(process.execPath,['--env-file=.env','dist/main.js'],{env:{...process.env,PORT:port,STORIES_ADMIN_GATEWAY_ENABLED:String(enabled),STORIES_GATEWAY_TOKEN:token,STORIES_PUBLIC_FEED_ENABLED:String(enabled)},stdio:'inherit'});
 for(let i=0;i<40;i++){if(child.exitCode!==null)throw Error('server exited');try{await request('/health/ready',200);return;}catch{}await sleep(500);}
 throw Error('readiness timed out');
}
async function stop(){if(!child)return;const p=child;child=null;if(p.exitCode!==null)return;const done=new Promise(resolve=>p.once('exit',resolve));p.kill('SIGTERM');await Promise.race([done,sleep(4000)]);if(p.exitCode===null&&p.signalCode===null){p.kill('SIGKILL');await done;}}
(async()=>{let id;try{
 await start(false);
 await request(path,404,{headers:auth});
 await request('/api/v1/stories/feed',404);
 await stop();
 await start(true);
 await request('/health/live',200);
 await request(path,401);
 await request(path,401,{headers:{Authorization:'Bearer '+'0'.repeat(64)}});
 const channels=await request(path+'/channels',200,{headers:auth});
 assert.ok(channels.some(c=>c.id==='kilogram-official'));
 const post=(route,body,status,headers=auth)=>request(path+route,status,{method:'POST',headers,body:JSON.stringify(body)});
 await post('/draft',{...draft,actorId:'forged'},400);
 await post('/draft',draft,400,{Authorization:'Bearer '+token,'Content-Type':'application/json'});
 await post('/draft',{...draft,title:'x'.repeat(17000)},413);
 await request(path+'/draft',415,{method:'POST',headers:{...auth,'Content-Encoding':'gzip'},body:gzipSync(JSON.stringify(draft))});
 const created=await post('/draft',draft,201);id=created.id;assert.equal(created.createdBy,'runtime-smoke');assert.equal(created.status,'DRAFT');
 await post('/'+id+'/publish',{revision:0},409);
 for(const locale of ['pl','en','ar','ru']){const f=await request('/api/v1/stories/feed?locale='+locale,200);assert.ok(!f.items.some(s=>s.id===id));}
 await request('/api/v1/stories/feed?locale=de',400);
 await post('/'+id+'/archive',{revision:0},201);id=undefined;
 console.log('Stories runtime smoke PASS');
 }finally{if(id){try{await request(path+'/'+id+'/archive',201,{method:'POST',headers:auth,body:JSON.stringify({revision:0})});}catch{console.error('Test draft cleanup failed; archive manually:',id);}}await stop();}})().catch(e=>{console.error(e.message);process.exitCode=1;});
