// Read-only DNS/TCP diagnostics. Never prints connection strings or passwords.
const dns=require('node:dns').promises;
const net=require('node:net');
async function check(key){
 let url;try{url=new URL(process.env[key]||'');if(!['postgres:','postgresql:'].includes(url.protocol))throw Error();}catch{console.log(key+': invalid or missing');return false;}
 const pooled=url.hostname.includes('-pooler.');
 console.log(key+': '+(pooled?'pooled':'direct/non-pooler')+'; sslmode='+ (url.searchParams.get('sslmode')==='require'?'require':'other or missing'));
 if(key==='DIRECT_URL'&&pooled)console.log('WARN: use direct connection from Neon Connect for migrations');
 try{await dns.lookup(url.hostname);console.log(key+' DNS PASS');}catch(e){console.log(key+' DNS FAIL '+(e.code||'unknown'));return false;}
 return new Promise(resolve=>{const s=net.createConnection({host:url.hostname,port:Number(url.port||5432)});let done=false;const finish=(ok,msg)=>{if(done)return;done=true;s.destroy();console.log(key+' TCP '+msg);resolve(ok);};s.setTimeout(8000);s.once('connect',()=>finish(true,'PASS'));s.once('timeout',()=>finish(false,'TIMEOUT'));s.once('error',e=>finish(false,'FAIL '+(e.code||'unknown')));});
}
(async()=>{const results=await Promise.all(['DATABASE_URL','DIRECT_URL'].map(check));if(!results.every(Boolean))process.exitCode=1;else console.log('TCP reachable; authentication and SQL not verified.');})().catch(()=>{console.error('Database diagnostic failed');process.exitCode=1;});
