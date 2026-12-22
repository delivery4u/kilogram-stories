// Explicit, read-only HTTP pilot. Never prints signed URLs, assets, response
// bodies, headers containing credentials, exception details, or the secret.
const {createHash} = require('node:crypto');
const {setTimeout: sleep} = require('node:timers/promises');
const HOST = 'stories-media.kilogram.info';
const BASE = 'https://' + HOST;
const ACCEPT = 'image/png, image/jpeg;q=0.9';
const VARIANT = 'kgstory960';
const MAX_BYTES = 10_000_000;
const own = (condition, message) => { if (!condition) throw new Error(message); };

async function inspect(response, expected, cache) {
  try {
    own(response.status === expected, 'Unexpected HTTP status');
    own(!response.redirected && !response.headers.has('location'), 'Unexpected redirect');
    const headers = response.headers;
    for (const [name, value] of [
      ['cache-control','private, no-store'], ['cdn-cache-control','no-store'],
      ['cloudflare-cdn-cache-control','no-store'], ['referrer-policy','no-referrer'],
      ['x-content-type-options','nosniff'],
      ['content-security-policy',"default-src 'none'; sandbox"],
    ]) {
      // Cloudflare can consume its own CDN-specific directive at the edge.
      // Its absence on the wire is not proof of unsafe caching.
      if (name === 'cloudflare-cdn-cache-control' && !headers.has(name)) continue;
      own(headers.get(name) === value, 'Invalid security header');
    }
    const edge = headers.get('cf-cache-status')?.toUpperCase();
    own(!edge || ['BYPASS','DYNAMIC'].includes(edge), 'Unexpected external cache status');
    own(!headers.has('set-cookie') && !headers.has('access-control-allow-origin'), 'Unexpected response credentials/CORS');
    for (const [,value] of headers) {
      own(!/imagedelivery[.]net|[?&](?:sig|exp)=|_kg-internal-media-cache/i.test(value), 'Origin disclosure');
    }
    const internal = headers.get('x-stories-media-cache');
    if (expected !== 200) {
      own(internal === null && headers.get('content-type')?.startsWith('text/plain'), 'Unexpected error response');
      const reader = response.body?.getReader();
      own(reader, 'Empty error response');
      let body = '', bytes = 0;
      try {
        for (;;) {
          const {done,value} = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          own(bytes <= 64, 'Oversized error response');
          body += Buffer.from(value).toString('utf8');
        }
      } finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
      own(body === (expected === 403 ? 'Forbidden' : 'Media unavailable'), 'Invalid error body');
      return null;
    }
    own(internal === cache, 'Unexpected internal cache status (check cold fixture and POP)');
    own(['image/png','image/jpeg'].includes(headers.get('content-type')), 'Unexpected image format');
    const length = Number(headers.get('content-length'));
    own(Number.isSafeInteger(length) && length > 0 && length <= MAX_BYTES, 'Invalid image length');
    const reader = response.body?.getReader();
    own(reader, 'Missing image body');
    const hash = createHash('sha256'); let received = 0;
    try {
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        received += value.byteLength;
        own(received <= length && received <= MAX_BYTES, 'Oversized image');
        hash.update(value);
      }
    } finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
    own(received === length, 'Image length mismatch');
    return hash.digest('hex');
  } finally { if (response.body && !response.body.locked) await response.body.cancel().catch(()=>{}); }
}

async function run({mode, env, signer, request=fetch, clock=Date.now, wait=sleep, report=console.log}) {
  own(mode === '--disabled' || mode === '--active', 'Explicit mode required');
  async function check(label, url, status, internal, method='GET', accept=ACCEPT) {
    // All signed requests use HTTPS. No redirect, token forwarding, HTTP cache
    // busting header, or retry. A fixed format profile enables a comparable HIT.
    try {
      const start = clock();
      const response = await request(url, {method, headers:{Accept:accept},
        credentials:'omit', redirect:'manual', signal:AbortSignal.timeout(12000)});
      const result = await inspect(response,status,internal);
      report(label + ' PASS HTTP ' + status + (internal ? ' ' + internal : '') + ' ' + Math.max(0,clock()-start) + ' ms');
      return result;
    } catch {
      // Do not surface fetch/URL/validation error objects that may embed grants.
      throw new Error(label + ' FAILED');
    }
  }
  if (mode === '--disabled') {
    await check('disabled', BASE+'/v1/image/pilot/kgstory960',503);
    return;
  }
  const asset = env.KG_STORIES_GATEWAY_TEST_ASSET_ID ?? '';
  const accountHash = env.STORIES_MEDIA_IMAGES_ACCOUNT_HASH ?? '';
  const generation = env.STORIES_MEDIA_CACHE_GENERATION ?? 'v1';
  const key = env.STORIES_MEDIA_GATEWAY_SIGNING_KEY ?? '';
  own(env.KG_STORIES_GATEWAY_CONFIRM_DISPOSABLE === 'true', 'Disposable asset confirmation required');
  own(/^[A-Za-z0-9_-]{1,128}$/.test(asset) && /^[A-Za-z0-9_-]{8,128}$/.test(accountHash) &&
    /^[A-Za-z0-9_-]{1,32}$/.test(generation) && /^[a-f0-9]{64}$/.test(key), 'Invalid pilot configuration');
  const signEnv = {STORIES_MEDIA_GATEWAY_SIGNING_ENABLED:'true', STORIES_MEDIA_GATEWAY_HOSTNAME:HOST,
    STORIES_MEDIA_GATEWAY_SIGNING_KEY:key};
  const start = clock(), exp = Math.floor(start/1000)+45;
  const first = signer(asset,VARIANT,exp,signEnv,start);
  const longer = signer(asset,VARIANT,exp+120,signEnv,start);
  own(typeof first === 'string' && typeof longer === 'string', 'Signer unavailable');
  const firstHash = await check('cold',first,200,'MISS');
  const warmHash = await check('different-grant',longer,200,'HIT');
  own(firstHash === warmHash,'Image mismatch');
  const tampered = longer.replace(/.$/, longer.endsWith('0')?'1':'0');
  await check('tampered',tampered,403);
  await check('unsigned',longer.split('?')[0],403);
  const internal = BASE+'/_kg-internal-media-cache/v1/'+generation+'/'+accountHash+'/'+asset+'/'+VARIANT+'/png-jpeg';
  await check('internal-key',internal,403);
  await check('method',longer,405,undefined,'OPTIONS');
  await check('unsupported-format',longer,406,undefined,'GET','image/svg+xml');
  await wait(Math.max(0, exp*1000-clock()+1100));
  await check('expired-exact-replay',first,403);
  own(await check('fresh-grant-after-expiry',longer,200,'HIT') === firstHash,'Warm image mismatch');
}
module.exports = {run};
if (require.main === module) {
  const mode = process.argv[2];
  (async () => {
    const signer = mode === '--active' ? require('../dist/media/gateway-signing').gatewayImageUrl : undefined;
    await run({mode,env:process.env,signer});
    console.log('Gateway pilot PASS');
  })().catch(() => { console.error('Gateway pilot FAILED (see last completed case; no grant details logged)'); process.exitCode=1; });
}
