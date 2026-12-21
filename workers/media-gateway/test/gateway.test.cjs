const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHmac} = require('node:crypto');
const {createGateway, CACHE_TTL_SECONDS} = require('../dist/gateway');
const {MAX_IMAGE_BYTES} = require('../dist/origin');
const {signingMessage, parseGrant, verifyGrant} = require('../dist/protocol');
const {negotiateFormat} = require('../dist/formats');
const worker = require('../dist/index').default;

const HOST = 'stories-media.kilogram.info';
const SECRET = '0123456789abcdef'.repeat(4); // public test fixture only
const NOW = 1797847200;
const ASSET = 'd90e7b6f-63c5-4588-b40e-1cbc9ec9cb00';
const VARIANT = 'kgstory960';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA1sAAAAASUVORK5CYII=', 'base64');
// Minimal signatures for format-negotiation boundary tests, not image decoder tests.
const fixtures = {
  'image/png': PNG,
  'image/jpeg': Buffer.from([255, 216, 255, 224, 0, 0, 255, 217]),
  'image/webp': Buffer.from('RIFF0000WEBPVP8 ', 'ascii'),
  'image/avif': Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypavif0000avifmif1')]),
};

function signed({host = HOST, asset = ASSET, variant = VARIANT, exp = NOW + 240,
  secret = SECRET, method = 'GET', domain = 'kg-stories-media', purpose = 'image-playback',
  version = 'v1'} = {}) {
  const path = `/${version}/image/${asset}/${variant}`;
  // Independent Node implementation, not using the Worker canonicalizer.
  const text = `${domain}\n${version}\n${purpose}\n${method}\n${host}\n${path}\n${exp}`;
  const sig = createHmac('sha256', Buffer.from(secret, 'hex')).update(text, 'utf8').digest('hex');
  return `https://${host}${path}?exp=${exp}&sig=${sig}`;
}
function req(url = signed(), headers = {}, method = 'GET') {
  return new Request(url, {method, headers});
}
function image(type = 'image/png', data = fixtures[type], headers = {}) {
  return new Response(data, {status:200, headers:{'Content-Type':type, ...headers}});
}
function harness(options = {}) {
  const state = {now:NOW * 1000, match:0, put:0, provider:0, fetch:0, events:[], keys:[], requests:[]};
  const store = options.store ?? new Map();
  const config = {hostname: HOST, signingKeyHex: SECRET, generation:'v1',
    imagesAccountHash:'test-account-hash', ...options.config};
  const originUrl = (asset, variant) => `https://imagedelivery.net/${config.imagesAccountHash}/${asset}/${variant}?exp=${NOW + 3600}&sig=${'a'.repeat(64)}`;
  const cache = {
    async match(key) {
      state.match++; state.keys.push(key.url);
      if (options.match) return options.match(key, state, store);
      return store.get(key.url)?.clone();
    },
    async put(key, response) {
      state.put++;
      if (options.put) return options.put(key, response, state, store);
      store.set(key.url, response.clone());
      await response.arrayBuffer();
    },
  };
  const origin = {
    async signedUrl(asset, variant, signal) {
      state.provider++;
      if (options.provider) return options.provider(asset, variant, signal, state, originUrl);
      return originUrl(asset, variant);
    },
  };
  const handle = createGateway({
    enabled: options.enabled ?? true,
    config, cache: options.noCache ? null : cache, origin: options.noOrigin ? null : origin,
    clock: () => state.now, telemetry: event => state.events.push(event),
    request: async (url, init) => {
      state.fetch++; state.requests.push({url, init});
      if (options.fetch) return options.fetch(url, init, state);
      return image();
    },
    timeouts: options.timeouts,
  });
  return {handle, state, store, config, originUrl};
}
async function status(response, expected) {
  assert.equal(response.status, expected);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('cdn-cache-control'), 'no-store');
  assert.equal(response.headers.get('cloudflare-cdn-cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('location'), null);
  if (expected !== 200) assert.ok(['Forbidden','Media unavailable'].includes(await response.text()));
}
function noIo(state) {
  assert.deepEqual([state.match, state.put, state.provider, state.fetch], [0,0,0,0]);
}
test('independent Node signer agrees with Web Crypto and the versioned message', async () => {
  const g = parseGrant(req(), HOST, NOW * 1000);
  assert.ok(g);
  assert.equal(g.sig, '26c9ad06ed885c1de2858891fb61fb9787ba902a01ba8ab041e7d9f676c94bae');
  assert.equal(signingMessage(g), `kg-stories-media\nv1\nimage-playback\nGET\n${HOST}\n/v1/image/${ASSET}/${VARIANT}\n${NOW + 240}`);
  assert.equal(await verifyGrant(g, SECRET), true);
  assert.equal(await verifyGrant(g, 'a'.repeat(64)), false);
});
test('valid grant MISS: origin identity, no forwarded client headers, isolated caches and sanitized response', async () => {
  const h = harness({fetch: () => image('image/png', PNG, {
    'cache-control':'public,max-age=99999', 'x-provider-secret':'hidden',
    'set-cookie':'abc=def', 'location':'https://imagedelivery.net/private', 'etag':'origin-etag',
  })});
  const response = await h.handle(req(signed(), {'Accept':'image/png', Cookie:'private=secret',
    Authorization:'Bearer private', Range:'bytes=0-4', 'If-None-Match':'origin-etag'}));
  await status(response, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
  assert.equal(response.headers.get('x-stories-media-cache'), 'MISS');
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('content-length'), String(PNG.length));
  assert.equal(response.headers.get('vary'), 'Accept');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('etag'), null);
  assert.equal(response.headers.get('x-provider-secret'), null);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.deepEqual([h.state.match,h.state.provider,h.state.fetch,h.state.put],[1,1,1,1]);
  const upstream = h.state.requests[0];
  assert.equal(upstream.url, h.originUrl(ASSET, VARIANT));
  assert.equal(upstream.init.redirect, 'manual');
  assert.deepEqual(Object.keys(upstream.init.headers).sort(), ['Accept','Accept-Encoding']);
  assert.equal(upstream.init.headers.Accept, 'image/png');
  const [key, cached] = [...h.store][0];
  assert.ok(key.startsWith(`https://${HOST}/_kg-internal-media-cache/v1/v1/`));
  assert.ok(!key.includes('sig=') && !key.includes('exp='));
  assert.equal(cached.headers.get('cache-control'), `public, max-age=${CACHE_TTL_SECONDS}`);
  assert.equal(cached.headers.get('set-cookie'), null);
  assert.equal(cached.headers.get('location'), null);
  assert.equal(cached.headers.get('content-type'), 'image/png');
  assert.deepEqual(h.state.events, ['cache_miss']);
});
const valid = signed();
const signature = new URL(valid).searchParams.get('sig');
const replaceSig = value => valid.replace(signature, value);
const denied = [
  ['wrong signature', replaceSig('0'.repeat(64))],
  ['missing signature', valid.split('&sig=')[0]],
  ['missing exp', valid.replace(/exp=\d+&/, '')],
  ['exp zero', valid.replace(/exp=\d+/, 'exp=0')],
  ['exp negative', valid.replace(/exp=\d+/, 'exp=-1')],
  ['exp scientific', valid.replace(/exp=\d+/, 'exp=1e9')],
  ['exp decimal', valid.replace(/exp=\d+/, 'exp=1797847440.0')],
  ['exp leading zero', valid.replace(/exp=\d+/, 'exp=01797847440')],
  ['exp unsafe', valid.replace(/exp=\d+/, 'exp=99999999999999999999')],
  ['exp previous second', signed({exp:NOW-1})],
  ['exp boundary', signed({exp:NOW})],
  ['exp over cap by one second', signed({exp:NOW+301})],
  ['changed exp', valid.replace(/exp=\d+/, 'exp='+String(NOW+241))],
  ['asset substitution', valid.replace(ASSET,'other-asset')],
  ['variant substitution', valid.replace(VARIANT,'kgstory1280')],
  ['public variant signed', signed({variant:'public'})],
  ['legacy variant signed', signed({variant:'stories'})],
  ['default alias signed', signed({variant:'default'})],
  ['signature for another host', signed({host:'test.example'}).replace('test.example',HOST)],
  ['wrong host', valid.replace(HOST, HOST+'.example')],
  ['insecure scheme', valid.replace('https:','http:')],
  ['alternate port', valid.replace(HOST, HOST+':8443')],
  ['other version', signed({version:'v2'})],
  ['other purpose', signed({purpose:'image-upload'})],
  ['other domain separator', signed({domain:'kg-other'})],
  ['other method in signature', signed({method:'HEAD'})],
  ['duplicate exp', valid+'&exp='+String(NOW+240)],
  ['duplicate sig', valid+'&sig='+signature],
  ['unknown query field', valid+'&x=1'],
  ['query reordering', valid.replace(/exp=([^&]+)&sig=(.*)/,'sig=$2&exp=$1')],
  ['percent encoded asset', valid.replace(ASSET,'%64'+ASSET.slice(1))],
  ['percent encoded slash', valid.replace('/'+ASSET+'/','/'+ASSET+'%2F')],
  ['percent encoded query key', valid.replace('exp=','%65xp=')],
  ['uppercase hex', replaceSig(signature.toUpperCase())],
  ['fragment', valid+'#x'],
  ['extra path segment', valid.replace('/v1/image/','/v1/image/extra/')],
  ['invalid asset signed', signed({asset:'bad.id'})],
  ['oversized asset signed', signed({asset:'a'.repeat(129)})],
  ['wrong endpoint', valid.replace('/v1/image/','/v1/video/')],
  ['missing entire query', valid.split('?')[0]],
];
for (const [label, url] of denied) test('denied: '+label+' before cache and origin', async () => {
  const h = harness();
  await status(await h.handle(req(url)),403);
  noIo(h.state);
});
test('denied: raw credentials before cache and origin (Request constructor itself rejects)', async()=>{
  const url=valid.replace(HOST,'user@'+HOST);
  assert.throws(()=>req(url));
  const h=harness();
  await status(await h.handle({method:'GET',url,headers:new Headers()}),403);
  noIo(h.state);
});
test('noncanonical raw paths and host spellings visible to the parser are rejected',async()=>{
  for(const url of [
    valid.replace(HOST,HOST.toUpperCase()), valid.replace(HOST,HOST+':443'),
    valid.replace('/v1/image/','/v1/./image/'), valid.replace('/v1/image/','/v1/%2e/image/'),
    valid.replace('/v1/image/','/v1/other/../image/'),
  ]){
    const h=harness();
    await status(await h.handle({method:'GET',url,headers:new Headers()}),403);
    noIo(h.state);
  }
});
for (const method of ['HEAD','POST','OPTIONS','PUT','DELETE']) test('method denied: '+method, async () => {
  const h = harness();
  const response = await h.handle(req(valid,{},method));
  await status(response,405);
  assert.equal(response.headers.get('allow'),'GET');
  noIo(h.state);
});
for (const exp of [NOW+1,NOW+300]) test('valid expiry at permitted boundary '+exp,async()=>{
  const h=harness(); await status(await h.handle(req(signed({exp}))),200);
});
for (const [label, options] of [
  ['missing secret',{config:{signingKeyHex:''}}],
  ['wrong secret encoding',{config:{signingKeyHex:'x'.repeat(64)}}],
  ['wrong secret length',{config:{signingKeyHex:'ab'.repeat(31)}}],
  ['invalid hostname',{config:{hostname:'https://'+HOST}}],
  ['invalid cache generation',{config:{generation:'../x'}}],
  ['missing account hash',{config:{imagesAccountHash:''}}],
  ['missing cache',{noCache:true}],
  ['missing provider',{noOrigin:true}],
  ['disabled',{enabled:false}],
]) test('configuration fails closed: '+label,async()=>{
  const h=harness(options);await status(await h.handle(req()),503);noIo(h.state);
});
test('real entrypoint remains unavailable even if enable is true',async()=>{
  await status(await worker.fetch(req(),{
    STORIES_MEDIA_GATEWAY_ENABLED:'true', STORIES_MEDIA_GATEWAY_HOSTNAME:HOST,
    STORIES_MEDIA_GATEWAY_SIGNING_KEY:SECRET, STORIES_MEDIA_CACHE_GENERATION:'v1',
    STORIES_MEDIA_IMAGES_ACCOUNT_HASH:'test-account-hash',
  }),503);
});
test('two valid grants with different expiry reuse a previously populated internal cache',async()=>{
  const h=harness();
  await status(await h.handle(req()),200);
  const r=await h.handle(req(signed({exp:NOW+299})));
  await status(r,200);
  assert.equal(r.headers.get('x-stories-media-cache'),'HIT');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),PNG);
  assert.deepEqual([h.state.match,h.state.provider,h.state.fetch,h.state.put],[2,1,1,1]);
  assert.equal(h.state.keys[0],h.state.keys[1]);
});
test('warm cache never authorizes expired, unsigned, tampered or internal-key requests',async()=>{
  const h=harness();
  await status(await h.handle(req()),200);
  const internal=[...h.store.keys()][0];
  for(const url of [replaceSig('b'.repeat(64)),valid.split('?')[0],internal,
    valid.replace(VARIANT,'kgstory1920'),valid.replace(ASSET,'other')]){
    await status(await h.handle(req(url)),403);
  }
  h.state.now=(NOW+240)*1000;
  await status(await h.handle(req()),403);
  assert.deepEqual([h.state.match,h.state.provider,h.state.fetch,h.state.put],[1,1,1,1]);
});
test('cache namespace separates asset, variant, format profile, account and generation',async()=>{
  const h=harness();
  await status(await h.handle(req()),200);
  await status(await h.handle(req(signed({asset:'different'}))),200);
  await status(await h.handle(req(signed({variant:'kgstory1280'}))),200);
  await status(await h.handle(req(valid,{'Accept':'image/png'})),200);
  const next=harness({store:h.store,config:{generation:'v2'}});
  await status(await next.handle(req()),200);
  const other=harness({store:h.store,config:{imagesAccountHash:'different-account'}});
  await status(await other.handle(req()),200);
  assert.equal(h.store.size,6);
  assert.deepEqual([h.state.fetch,next.state.fetch,other.state.fetch],[4,1,1]);
});
test('cache read error does not silently fall back to origin',async()=>{
  const h=harness({match(){throw Error('private https://origin?sig=SECRET');}});
  await status(await h.handle(req()),503);
  assert.equal(h.state.fetch,0);assert.equal(h.state.put,0);
  assert.deepEqual(h.state.events,['cache_error']);
});
test('cache write error fails closed and never exposes provider errors',async()=>{
  const h=harness({put(){throw Error('secret URL');}});
  await status(await h.handle(req()),503);
  assert.equal(h.state.fetch,1);
  assert.deepEqual(h.state.events,['cache_error']);
});
test('cache hit with invalid MIME or body is not returned or repaired from origin',async()=>{
  for(const cached of [image('text/html',Buffer.from('<html>')),image('image/png',Buffer.from('bad'),{'Content-Length':'3'}),image()]){
    const h=harness({match:()=>cached});await status(await h.handle(req()),503);
    assert.equal(h.state.fetch,0);assert.equal(h.state.put,0);
  }
});
test('cache match timeout fails closed',async()=>{
  const h=harness({match:()=>new Promise(()=>{}),timeouts:{cacheMs:15,originMs:100}});
  await status(await h.handle(req()),503);assert.equal(h.state.fetch,0);
});
test('cache write timeout fails closed',async()=>{
  const h=harness({put:()=>new Promise(()=>{}),timeouts:{cacheMs:15,originMs:100}});
  await status(await h.handle(req()),503);assert.equal(h.state.fetch,1);
});
for (const type of Object.keys(fixtures)) test('format '+type+' accepted, cached and reused only for compatible requests',async()=>{
  const h=harness({fetch:()=>image(type)});
  const headers={Accept:type};
  await status(await h.handle(req(valid,headers)),200);
  const r=await h.handle(req(valid,headers));await status(r,200);
  assert.equal(r.headers.get('content-type'),type);
  assert.equal(r.headers.get('x-stories-media-cache'),'HIT');
  assert.equal(h.state.fetch,1);
});
test('generic clients cannot receive AVIF/WebP; explicit q=0 exclusions respected',async()=>{
  assert.equal(negotiateFormat('*/*').key,'png-jpeg');
  assert.equal(negotiateFormat(null).key,'png-jpeg');
  assert.equal(negotiateFormat('image/avif;q=0,image/webp;q=0,image/*').key,'png-jpeg');
  assert.equal(negotiateFormat('image/png;q=0,*/*').key,'jpeg');
  assert.equal(negotiateFormat('image/webp;q=0.1,image/png;q=1').key,'png-webp');
  assert.equal(negotiateFormat('image/png;q=1,image/webp;q=0.1').key,'png-webp');
  assert.equal(negotiateFormat('image/avif;q=0.9,image/webp;q=0.8,image/*;q=0.5').accept,'image/avif, image/webp;q=0.9, image/png;q=0.8, image/jpeg;q=0.7');
  assert.equal(negotiateFormat('image/png;q=garbage'),null);
  assert.equal(negotiateFormat('image/png;q=1,image/png;q=0'),null);
  const h=harness({fetch:()=>image('image/avif')});
  await status(await h.handle(req(valid,{'Accept':'image/avif'})),200);
  await status(await h.handle(req(valid,{'Accept':'*/*'})),502);
  assert.equal(h.store.size,1);
});
test('unsupported Accept returns 406 and no cache or origin access',async()=>{
  const h=harness();
  await status(await h.handle(req(valid,{'Accept':'image/svg+xml,image/png;q=0'})),406);
  noIo(h.state);
});
const badProviders = [
 ['untrusted host',s=>s.replace('imagedelivery.net','example.com')],
 ['subdomain',s=>s.replace('imagedelivery.net','imagedelivery.net.evil.example')],
 ['HTTP',s=>s.replace('https:','http:')],
 ['credentials',s=>s.replace('imagedelivery.net','x@imagedelivery.net')],
 ['port',s=>s.replace('imagedelivery.net','imagedelivery.net:8443')],
 ['wrong account',s=>s.replace('test-account-hash','another-account')],
 ['wrong asset',s=>s.replace(ASSET,'different')],
 ['wrong variant',s=>s.replace(VARIANT,'kgstory1920')],
 ['missing signature',s=>s.split('&sig=')[0]],
 ['unknown parameter',s=>s+'&next=https://evil.example'],
 ['duplicate exp',s=>s+'&exp=1797850800'],
 ['encoded path',s=>s.replace(ASSET,'%64'+ASSET.slice(1))],
 ['fragment',s=>s+'#hidden'],
 ['expired upstream signature',s=>s.replace(/exp=\d+/,'exp='+NOW)],
 ['no URL',()=>undefined],
];
for(const [label, mutate] of badProviders) test('origin rejects '+label+' before outbound fetch',async()=>{
  const h=harness({provider:(asset,variant,signal,state,url)=>mutate(url(asset,variant))});
  await status(await h.handle(req()),502);
  assert.equal(h.state.fetch,0);assert.equal(h.state.put,0);
});
test('origin accepts canonical reversed exp/sig order from binding',async()=>{
  const h=harness({provider:(asset,variant,signal,state,url)=>url(asset,variant).replace(/exp=([^&]+)&sig=(.*)/,'sig=$2&exp=$1')});
  await status(await h.handle(req()),200);
});
const badResponses = [
  ['MIME',()=>image('text/html',Buffer.from('html'))],
  ['SVG',()=>image('image/svg+xml',Buffer.from('<svg>'))],
  ['mislabeled bytes',()=>image('image/png',Buffer.from('<html>'))],
  ['empty body',()=>new Response(null,{headers:{'Content-Type':'image/png'}})],
  ['zero length',()=>image('image/png',PNG,{'Content-Length':'0'})],
  ['length mismatch short',()=>image('image/png',PNG,{'Content-Length':String(PNG.length+1)})],
  ['length mismatch long',()=>image('image/png',PNG,{'Content-Length':String(PNG.length-1)})],
  ['declared oversized',()=>image('image/png',PNG,{'Content-Length':String(MAX_IMAGE_BYTES+1)})],
  ['unbounded chunk oversized',()=>image('image/png',new Uint8Array(MAX_IMAGE_BYTES+1))],
  ['compressed',()=>image('image/png',PNG,{'Content-Encoding':'gzip'})],
  ['range',()=>new Response(PNG,{status:206,headers:{'Content-Type':'image/png','Content-Range':'bytes 0-5/10'}})],
  ['redirect',()=>new Response(null,{status:302,headers:{Location:'https://example.com/secret'}})],
  ['already redirected',()=>Object.defineProperty(image(),'redirected',{value:true})],
  ['different response URL',()=>Object.defineProperty(image(),'url',{value:'https://example.com/private'})],
  ['network error',()=>{throw Error('upstream secret');}],
  ['absent response',()=>undefined],
  ...[403,404,429,500,502,503].map(code=>['HTTP '+code,()=>new Response('error',{status:code})]),
];
for(const [label,make] of badResponses) test('origin fail closed: '+label,async()=>{
  const h=harness({fetch:make});
  await status(await h.handle(req()),502);
  assert.equal(h.state.put,0);assert.equal(h.store.size,0);
});
test('provider timeout aborts signal and makes no outbound request',async()=>{
  let aborted=false;
  const h=harness({provider:(a,v,signal)=>{signal.addEventListener('abort',()=>{aborted=true});return new Promise(()=>{});},
    timeouts:{cacheMs:100,originMs:20}});
  await status(await h.handle(req()),502);
  assert.equal(aborted,true);assert.equal(h.state.fetch,0);assert.equal(h.state.put,0);
});
test('origin body timeout cancels a stalled stream without caching a partial image',async()=>{
  let cancelled=false;
  const h=harness({fetch:()=>new Response(new ReadableStream({
    start(c){c.enqueue(PNG);},cancel(){cancelled=true;},
  }),{headers:{'Content-Type':'image/png'}}),timeouts:{cacheMs:100,originMs:20}});
  await status(await h.handle(req()),502);
  assert.equal(cancelled,true);assert.equal(h.state.put,0);
});
test('expiry while waiting for cache HIT denies bytes',async()=>{
  const h=harness({match:(key,state)=>{state.now=(NOW+240)*1000;return image('image/png',PNG,{'Content-Length':String(PNG.length)});}});
  await status(await h.handle(req()),403);assert.equal(h.state.fetch,0);
});
test('expiry while waiting for cache MISS denies origin fetch',async()=>{
  const h=harness({match:(key,state)=>{state.now=(NOW+240)*1000;return undefined;}});
  await status(await h.handle(req()),403);assert.equal(h.state.provider,0);
});
test('expiry while waiting for signed origin URL denies outbound fetch',async()=>{
  const h=harness({provider:(asset,variant,signal,state,url)=>{state.now=(NOW+240)*1000;return url(asset,variant);}});
  await status(await h.handle(req()),403);assert.equal(h.state.fetch,0);
});
test('expiry while waiting for origin headers prevents cache and delivery',async()=>{
  const h=harness({fetch:(url,init,state)=>{state.now=(NOW+240)*1000;return image();}});
  await status(await h.handle(req()),403);assert.equal(h.state.put,0);
});
test('expiry while reading origin stream prevents cache and delivery',async()=>{
  const h=harness({fetch:(url,init,state)=>new Response(new ReadableStream({pull(c){
    c.enqueue(PNG);state.now=(NOW+240)*1000;c.close();
  }}),{headers:{'Content-Type':'image/png'}})});
  await status(await h.handle(req()),403);assert.equal(h.state.put,0);
});
test('expiry while awaiting cache write prevents delivery even if internal entry existed',async()=>{
  const h=harness({put:async(key,response,state,store)=>{
    store.set(key.url,response.clone());await response.arrayBuffer();state.now=(NOW+240)*1000;
  }});
  await status(await h.handle(req()),403);assert.equal(h.store.size,1);
  await status(await h.handle(req()),403);assert.equal(h.state.match,1);
});

test('expiry while reading previously validated cache body denies delivery',async()=>{
  const h=harness({match:(key,state)=>new Response(new ReadableStream({pull(c){
    c.enqueue(PNG);state.now=(NOW+240)*1000;c.close();
  }}),{headers:{'Content-Type':'image/png','Content-Length':String(PNG.length)}})});
  await status(await h.handle(req()),403);assert.equal(h.state.fetch,0);
});
test('cache copy uses bounded byte reader even with dishonest stored length',async()=>{
  const h=harness({match:()=>image('image/png',new Uint8Array(MAX_IMAGE_BYTES+1),{'Content-Length':String(PNG.length)})});
  await status(await h.handle(req()),503);assert.equal(h.state.fetch,0);
});
test('origin body can be streamed in chunks without Content-Length',async()=>{
  const h=harness({fetch:()=>new Response(new ReadableStream({start(c){
    c.enqueue(PNG.subarray(0,20));c.enqueue(PNG.subarray(20));c.close();
  }}),{headers:{'Content-Type':'image/png'}})});
  const r=await h.handle(req());await status(r,200);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),PNG);
});

test('origin body of exactly MAX_IMAGE_BYTES passes the bounded read',async()=>{
  const data = Buffer.alloc(MAX_IMAGE_BYTES);PNG.copy(data);
  const h=harness({fetch:()=>image('image/png',data,{'Content-Length':String(data.length)})});
  const response=await h.handle(req());
  await status(response,200);
  assert.equal(Number(response.headers.get('content-length')),MAX_IMAGE_BYTES);
  assert.equal((await response.arrayBuffer()).byteLength,MAX_IMAGE_BYTES);
});
