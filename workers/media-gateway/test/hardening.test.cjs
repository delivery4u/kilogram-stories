const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createGateway} = require('../dist/gateway');
const {parseGrant, verifyGrant, VARIANTS} = require('../dist/protocol');
const worker = require('../dist/index').default;
const {run} = require('../../../scripts/media-gateway-live-smoke.cjs');

const HOST = 'stories-media.kilogram.info';
const KEY = 'ab0123456789cdef'.repeat(4); // public fixture, never a deployment key
const NOW = 1797847200000;
const ASSET = 'disposable_test_asset';
const HASH = 'test-account-hash';
const env = {STORIES_MEDIA_GATEWAY_SIGNING_ENABLED:'true', STORIES_MEDIA_GATEWAY_HOSTNAME:HOST, STORIES_MEDIA_GATEWAY_SIGNING_KEY:KEY};
const config = {hostname:HOST, signingKeyHex:KEY, generation:'v1', imagesAccountHash:HASH};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA1sAAAAASUVORK5CYII=', 'base64');
const signer = async () => (await import('../../../src/media/gateway-signing.ts')).gatewayImageUrl;

function assertPrivate(r,status) {
  assert.equal(r.status,status);
  assert.equal(r.headers.get('cache-control'),'private, no-store');
  assert.equal(r.headers.get('cdn-cache-control'),'no-store');
  assert.equal(r.headers.get('cloudflare-cdn-cache-control'),'no-store');
  assert.equal(r.headers.get('content-security-policy'),"default-src 'none'; sandbox");
  assert.equal(r.headers.get('referrer-policy'),'no-referrer');
  assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert.equal(r.headers.get('location'),null);
  if(status!==200) assert.equal(r.headers.get('x-stories-media-cache'),null);
}

test('Wrangler disables pre-execution Workers Caching and stays inactive', () => {
  const toml = readFileSync(join(__dirname,'../wrangler.toml'),'utf8');
  assert.match(toml,/^\[cache\]\s*\nenabled = false\s*$/m);
  assert.doesNotMatch(toml,/^\s*enabled\s*=\s*true\s*$/m);
  assert.match(toml,/^workers_dev = false$/m);
  assert.match(toml,/^preview_urls = false$/m);
  assert.match(toml,/^STORIES_MEDIA_GATEWAY_ENABLED = "false"$/m);
  assert.match(toml,/^\[images\]\s*\nbinding = "IMAGES"$/m);
  assert.doesNotMatch(toml,/^\s*(?:routes?\s*=|\[\[routes\]\]|account_id\s*=|STORIES_MEDIA_GATEWAY_SIGNING_KEY\s*=)/m);
  const entry = readFileSync(join(__dirname,'../src/index.ts'),'utf8');
  assert.match(entry,/globalThis[.]caches/);
  assert.match(entry,/[?][.]default/);
});

test('actual Stories API signer interoperates with Worker for every variant and expiry boundary', async () => {
  const sign = await signer();
  for(const variant of VARIANTS) for(const ttl of [1,120,300]) {
    const url = sign(ASSET,variant,NOW/1000+ttl,env,NOW);
    const grant = parseGrant(new Request(url),HOST,NOW);
    assert.ok(grant);
    assert.equal(grant.variant,variant);
    assert.equal(await verifyGrant(grant,KEY),true);
    assert.equal(await verifyGrant(grant,'00'.repeat(32)),false);
    assert.equal(parseGrant(new Request(url),HOST,(NOW/1000+ttl)*1000),null);
  }
  assert.equal(sign(ASSET,VARIANTS[0],NOW/1000+1,{},NOW),null);
});

test('actual signer URLs cannot be used over HTTP or on the internal path, without entering cache or origin', async () => {
  const sign = await signer();
  const url = sign(ASSET,VARIANTS[0],NOW/1000+120,env,NOW);
  let io=0;
  const handler = createGateway({enabled:true,config,clock:()=>NOW,
    cache:{match:async()=>{io++; throw Error('unexpected cache');},put:async()=>{io++;}},
    origin:{signedUrl:async()=>{io++;throw Error('unexpected origin');}}});
  for(const invalid of [
    url.replace('https:','http:'),
    url.replace('/v1/image/','/_kg-internal-media-cache/v1/v1/'),
    url.replace(ASSET,'other'),
    url.replace(VARIANTS[0],VARIANTS[1]),
    url+'\n',
  ]) {
    // Raw request URL test includes spellings a runtime might normalize.
    const r=await handler({method:'GET',url:invalid,headers:new Headers()});
    assertPrivate(r,403);
    assert.equal(await r.text(),'Forbidden');
  }
  assert.equal(io,0);
});

test('disabled entrypoint does not touch runtime cache or Images binding; acquisition errors remain no-store', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,'caches');
  let reads=0;
  try {
    Object.defineProperty(globalThis,'caches',{configurable:true,get(){reads++;throw Error('private credential');}});
    const env = {STORIES_MEDIA_GATEWAY_ENABLED:'false',get IMAGES(){reads++;throw Error('private credential');}};
    const r = await worker.fetch(new Request('https://'+HOST+'/pilot'),env);
    assertPrivate(r,503);
    assert.equal(reads,0);
    const failed = await worker.fetch(new Request('https://'+HOST+'/pilot'),{STORIES_MEDIA_GATEWAY_ENABLED:'true'});
    assertPrivate(failed,503);
    assert.equal(await failed.text(),'Media unavailable');
    assert.equal(reads,1);
    Object.defineProperty(globalThis,'caches',{configurable:true,value:{default:{}}});
    const bindingFailed=await worker.fetch(new Request('https://'+HOST+'/pilot'),{
      STORIES_MEDIA_GATEWAY_ENABLED:'true',get IMAGES(){throw Error('private credential');}
    });
    assertPrivate(bindingFailed,503);
    assert.equal(await bindingFailed.text(),'Media unavailable');
  } finally {
    if(descriptor)Object.defineProperty(globalThis,'caches',descriptor);
    else delete globalThis.caches;
  }
});

test('live pilot disabled mode is a single unsigned request and explicit opt-in guards active mode', async () => {
  let calls=0;
  const request = async (url) => {
    calls++;
    assert.equal(url,'https://'+HOST+'/v1/image/pilot/kgstory960');
    return createGateway({enabled:false,config,cache:null,origin:null})(new Request(url));
  };
  await run({mode:'--disabled',env:{},request,report:()=>{}});
  await assert.rejects(run({mode:'--active',env:{},request,report:()=>{}}));
  await assert.rejects(run({env:{},request,report:()=>{}}));
  assert.equal(calls,1);
});

test('live pilot exercises real signer and core handler, fresh HIT after expired exact replay', async () => {
  const sign = await signer(); let now=NOW, origin=0, matches=0;
  const entries = new Map(), labels=[];
  const handle = createGateway({enabled:true,config,clock:()=>now,cache:{
    async match(k){ matches++; return entries.get(k.url)?.clone(); },
    async put(k,r){entries.set(k.url,r.clone());await r.arrayBuffer();}
  },origin:{
    async signedUrl(id,variant){origin++;return 'https://imagedelivery.net/'+HASH+'/'+id+'/'+variant+'?exp='+ (Math.floor(now/1000)+120)+'&sig='+'a'.repeat(64);}
  },request:async()=>new Response(png,{headers:{'Content-Type':'image/png','Content-Length':String(png.length)}})});
  await run({mode:'--active',env:{...env,KG_STORIES_GATEWAY_CONFIRM_DISPOSABLE:'true',
    KG_STORIES_GATEWAY_TEST_ASSET_ID:ASSET,STORIES_MEDIA_IMAGES_ACCOUNT_HASH:HASH},
    signer:sign,request:async(url,init)=>handle(new Request(url,init)),clock:()=>now,
    wait:async ms=>{now+=ms;},report:line=>labels.push(line)});
  assert.equal(origin,1);
  assert.equal(matches,3);
  assert.equal(labels.length,9);
  assert.ok(labels.some(line=>line.startsWith('expired-exact-replay PASS HTTP 403')));
  assert.ok(labels.some(line=>line.startsWith('fresh-grant-after-expiry PASS HTTP 200 HIT')));
  assert.ok(labels.every(line=>!line.includes(KEY)&&!line.includes(ASSET)&&!line.includes('https://')));
});

test('pilot fails closed if external cache reports HIT even on a nominally disabled response', async () => {
  const handle=createGateway({enabled:false,config,cache:null,origin:null});
  await assert.rejects(run({mode:'--disabled',env:{},report:()=>{},request:async url=>{
    const r=await handle(new Request(url));r.headers.set('CF-Cache-Status','HIT');return r;
  }}),/disabled FAILED/);
});
