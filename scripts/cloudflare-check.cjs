const {readMediaConfig}=require('../dist/media/config');
const {CloudflareMediaClient,CloudflareError}=require('../dist/media/cloudflare');
(async()=>{
  let config;
  try{config=readMediaConfig(process.env,true);}
  catch(e){console.error(e.message);process.exitCode=1;return;}
  console.log('Media configuration PASS (values redacted)');
  const client=new CloudflareMediaClient(config);
  for(const [name,check] of [['Images',()=>client.verifyImages()],['Stream',()=>client.verifyStream()]]){
    try{await check();console.log(name+' read-only API check PASS');}
    catch(e){console.error(e instanceof CloudflareError?e.message:name+' check failed');process.exitCode=1;}
  }
  if(!process.exitCode) console.log('Cloudflare provider foundation PASS; upload, signing and write permissions not tested.');
})().catch(()=>{console.error('Cloudflare check failed');process.exitCode=1;});
