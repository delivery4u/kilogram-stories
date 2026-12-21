# KG-STORIES-PERF-3A.1-FIX.4B.1A — Secure Media Gateway Worker Foundation

**Scope:** isolated, inactive TypeScript Worker foundation, no provider binding,
no deployed Worker, no DNS/route, no production secrets, no API or client
changes. Base: `d78593f9277555fff5a7e615482c7207f2f86e20` (merged PR #5,
Secure Adaptive Delivery). The existing NestJS build remains confined to
`src/`. The existing Render build/deploy and dependency lock are unchanged.

## Current baseline and integration findings

- Stories upload requests `requireSignedURLs=true`, and asset inspection
  requires it. This proves the code policy, not the state of every hosted asset.
- `src/media/adaptive-images.ts` admits only three verified scale-down variants:
  economy = kgstory960, premium = kgstory1280, HD/default = kgstory1920.
  Public playback and admin preview already use the verified profile.
- Public playback grants cap expiry at five minutes and at story expiry,
  rechecking the story/asset after signing. The new gateway will complement,
  not replace, those database admission checks. Stream HLS remains unchanged.
- `confirmReady` still uses a server-side signed image URL for dimensions.
  Review specifically in FIX.4B.2; do not expose that URL to clients.
- In the supplied WEB snapshot (2026-12-21), `src/features/stories/public-playback.ts`
  currently admits only `imagedelivery.net` for image playback. It will reject
  the new gateway hostname until FIX.4B.3. Main API admin gateway passes
  preview calls to Stories; do not change it in this delta. Mobile/Admin require
  separate compatibility review before issuing new URLs.

## Wire contract (v1, proposed for review before signer integration)

```text
GET https://stories-media.kilogram.info/v1/image/{assetId}/{variant}?exp={unixSeconds}&sig={lowercaseHexHmac}
```

- HTTPS, exact configured hostname, GET only. No path aliases, extra query
  keys, duplicate keys, rearranged parameters, percent-encoded route/query
  fields or alternate variant names. Asset ID: ASCII `[A-Za-z0-9_-]{1,128}`.
- `exp`: canonical positive decimal integer Unix seconds (no leading zero,
  sign, fractional component or scientific notation). At every admission
  decision: `floor(nowMs/1000) < exp <= floor(nowMs/1000)+300`.
  No clock-skew grace. Enforce story expiry in the API when issuing grants.
- `sig`: exactly 64 lowercase hex characters, HMAC-SHA256 with a dedicated
  32-byte random key stored as a 64-character lowercase hex secret.
  Decode the hex into bytes; **do not** HMAC with the UTF-8 hex string.
  Use an independent key and hostname in each environment; the hostname is
  signed. Never reuse the Cloudflare origin key. Generate a real key locally
  with `openssl rand -hex 32` when the separately approved integration stage
  calls for it. Never paste production secrets into a PR or log.

UTF-8 message (seven LF-separated lines, no final newline):

```text
kg-stories-media
v1
image-playback
GET
stories-media.kilogram.info
/v1/image/{assetId}/{variant}
{exp}
```

The version and purpose domain-separate the HMAC. The exact path binds both
asset ID and variant. Worker uses Web Crypto `subtle.verify`; Node uses the
standard `createHmac('sha256', Buffer.from(secretHex, 'hex'))`. No shared
Node runtime dependency. A fixed synthetic Node/Web Crypto vector is tested.

The Worker sees the URL after runtime/edge normalization; the parser rejects
every noncanonical form still visible to it. It cannot certify what a CDN or
HTTP client normalized before constructing Request. Such normalization cannot
authorize a different signed asset/variant; verify actual edge normalization
and routes in the integration gate.

## Authorization and cache boundary

1. Require enabled flag, valid configuration, cache and origin adapter.
2. Parse method, path, host and query, validate expiry, verify HMAC.
3. Recheck expiry; negotiate a bounded format profile; only then access cache.
4. MISS: obtain a signed origin URL from the trusted adapter, constrain it
   to HTTPS imagedelivery.net, exact account hash/asset/variant, two signed
   query fields; no redirects, no request-supplied URLs or forwarded credentials.
5. Check status 200, MIME, byte-length bounds and lightweight format signature.
   Read with a bounded growing buffer: max 10,000,000 bytes and 16,384 chunks,
   including missing/dishonest Content-Length. Signature checks are not a full
   decoder; the origin must be trusted. Cache reads require valid stored length
   and undergo the same byte checks. Origin budget 4 seconds incl provider,
   fetch and body; cache operations 1.5 seconds each. Timeout aborts origin read
   and fails closed; cache API operations themselves may not be cancellable.
6. Recheck expiry after cache match, origin read, cache write and constructing
   the final response. A new request at `now >= exp` never receives bytes,
   including HIT. No guarantee to terminate a transfer already started before
   expiry. A previously downloaded copy cannot be erased by the gateway.

Cache key uses a synthetic GET request on the configured Worker hostname:

```text
/_kg-internal-media-cache/v1/{generation}/{accountHash}/{assetId}/{variant}/{formatProfile}
```

This path is not a routable media endpoint in the handler. No `sig` or `exp`
in the internal key, so independent valid grants share a cached object.
The origin account is included to avoid cross-account reuse if migrated.
Cache API is edge-local; it is not a globally coherent persistent store.

Accept normalization uses explicit support for AVIF/WebP; wildcard/generic
clients are admitted for PNG/JPEG, respecting specificity and q=0 exclusions.
The profile orders accepted types by q then a fixed preference order
(AVIF, WebP, PNG, JPEG); normalized upstream Accept uses bounded ranks.
There are at most 64 ordered nonempty subsets. Different profiles have
different cache keys, and an incompatible returned Content-Type is refused.
Actual negotiated output with Safari, Chrome and native clients must be
verified in FIX.4B.1B/4B.3. Other image types, SVG, ranges, and redirects are
not accepted as origin responses. Incoming range/conditional/auth/cookie
headers are never forwarded or used for cache lookup.

Only validated image bytes and safe MIME/length enter the cache. Internal
cache response uses `public, max-age=3600`; client copy uses
`Cache-Control: private, no-store`, `CDN-Cache-Control: no-store`,
`Cloudflare-CDN-Cache-Control: no-store`, MIME, length, `Vary: Accept`,
`nosniff`, `Referrer-Policy: no-referrer` and restrictive CSP. CORP allows
cross-origin image embedding; no CORS read permission or OPTIONS route until
client requirements are reviewed. No provider headers or URL are returned.
`X-Stories-Media-Cache: HIT|MISS` is visible only after a valid grant.

Error statuses: 403 invalid/expired grant; 405 method; 406 incompatible format;
502 origin unavailable; 503 disabled/misconfigured/cache/internal failure.
All are no-store, generic bodies, no redirect. Cache exception does not fall
back to origin. Await cache write; a rejected/timeout write is fail closed.
A successful Cache API put is not a guarantee of persistence. A timed-out
cache write may complete later internally, but no bytes are issued to that
request. The key remains inaccessible without fresh authorization.

Telemetry is a fixed event vocabulary only (no asset IDs, URLs, query strings,
exceptions or secrets). Cloudflare persistent observability is disabled in
this foundation. Before turning logs on, verify request URL/query redaction,
tail/export/zone logs and other operational surfaces; do not enable raw
invocation URLs. Signed playback URLs are bearer credentials.

## Cache generation, expiry and revocation

Changing `STORIES_MEDIA_CACHE_GENERATION` creates a new cache namespace after
redeploy; it does not revoke a still-valid grant. A withdrawn or deleted
story may be accessible with an already issued valid grant for at most 300
seconds (as long as a cached object exists), subject to the later API signer
enforcing story expiry. Revocation of an individual grant before its expiry
is not implemented; no DB, KV, D1, Redis or Durable Object lookup per request.
Rotating the gateway key rejects old signatures; origin key/cache invalidation
is independent. No rotation or deletion in this delta.

## Configuration and safe local validation

`workers/media-gateway/wrangler.toml` is deliberately inert:
`workers_dev=false`, `preview_urls=false`, no routes, no account ID,
no Images binding, `STORIES_MEDIA_GATEWAY_ENABLED=false`. The real Worker
entrypoint has no origin adapter, so setting enabled alone cannot serve
media, including from an existing cache. The unit test harness supplies
a mocked cache/provider/clock/fetch. The gateway secret and account hash
are intentionally absent from committed vars.

From repository root, Node 22.22.3:

```sh
npm ci --no-audit --no-fund
npm run test:media-gateway
npm run prisma:validate
npm run typecheck
npm run build
npm test
```

Set `DATABASE_URL` and `DIRECT_URL` to a development/test database for
Prisma validation (not production). New tests use only native Node/Web
APIs and the existing TypeScript compiler. CI adds one step to the existing
verify job; no cloud credentials/services are required by the Worker tests.
Existing CI still runs its separate PostgreSQL migration/health and
dependency audit. No dependency changes, no Worker build in Render.

Local bundle verification, **not deployment** (optional, outside Render/CI):

```sh
WRANGLER_SEND_METRICS=false npx --yes wrangler@4.176.0 deploy --dry-run \
  --config workers/media-gateway/wrangler.toml --outdir /tmp/kg-stories-worker-dry-run
```

Do not remove `--dry-run` or add routes/secrets/binding in this delta.
No live traffic, Cloudflare account access, actual HMAC CPU or real CDN
cache behavior is tested by these commands.

## Required gates (not completed here)

FIX.4B.1B: verify paid Images storage entitlement, actual Hosted Images
Binding contract (`signedUrl({variant,expiresIn})` returns URL string),
account hash/path and real response metadata. Test Cache API read/write,
Content-Length after storage, actual format negotiation, timeouts,
size distribution and operational cost/limits. The deliberately bounded
pre-response buffering on both MISS and HIT, with awaited cache put, favors
fail-closed validation; measure memory/concurrency, TTFB and Workers Free
CPU before enabling. Do not equate this local suite with a 10 ms Worker
CPU benchmark. If binding is unavailable, obtain a decision on alternatives;
do not add a direct client URL or origin-key fallback.

FIX.4B.2/.3: issue v1 grants in Stories with existing expiry/admission logic
and default-off flag; compatibility gate for older WEB/MOBILE/ADMIN;
do not modify VIDEO. Review CSP/image hosts/referrer policies and clients'
disk/cache/lifecycle handling.

FIX.4B.4/4C: dedicated custom domain with fail-closed routing, no alternate
origin, ensure cache rules cannot bypass Worker authorization, verify
synthetic key is inaccessible directly from the edge. Verify all real
images have requireSignedURLs and all account variants (including legacy
`public`) lack privacy bypass, or isolate/remediate safely with approval.
Check existing signed native URLs still valid in edge cache and plan
legacy URL remediation; Worker cannot stop an exposed direct-origin link.
Verify CORS, Logging/URL redaction, clock sync, cache/format/size/CPU limits,
production HIT/MISS/403 and Stream separately. Never enable globally until
compatibility and bypass testing pass. No automatic plan upgrades.

## Documentation verified (2026-12-21)

- [Hosted Images binding](https://developers.cloudflare.com/images/storage/binding/):
  hosted storage requires an Images storage plan; signedUrl accepts variant
  and expiry and returns a string (actual entitlement not verified).
- [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/):
  cache.put honors cache-control, no stale-while-revalidate support in Cache
  API, and cache.put may resolve regardless of successful storage.
- [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/):
  explicit workers.dev and preview URL disablement, compatibility date.
- [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/):
  observability configuration and request logging considerations.
- [Private hosted Images](https://developers.cloudflare.com/images/optimization/hosted-images/serve-private-images/):
  a variant configured for public access may bypass image-private mode.

## Local verification on the reviewed delta (2026-12-21)

Node 22.22.3: Prisma validation PASS; existing API TypeScript and build PASS;
existing Stories tests **112/112 PASS**; isolated Worker TypeScript compilation
and behavior tests **125/125 PASS**; `npm audit --omit=dev --audit-level=low`
reported zero vulnerabilities. Wrangler 4.176.0 dry-run compiled the final
bundle (15.54 KiB, gzip 4.98 KiB) and exited without deployment.
The local environment did not run a real PostgreSQL service, the migration
and health check remain CI gates. No live Cloudflare or production tests.
